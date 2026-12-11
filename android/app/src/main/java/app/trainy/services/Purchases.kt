package app.trainy.services

import android.app.Activity
import app.trainy.BuildConfig
import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.trainy.core.JourneyPass
import app.trainy.core.ProAccess
import app.trainy.core.ProProduct
import app.trainy.core.PurchaseRecord
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.ConsumeParams
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.android.billingclient.api.acknowledgePurchase
import com.android.billingclient.api.consumePurchase
import com.android.billingclient.api.queryProductDetails
import com.android.billingclient.api.queryPurchasesAsync
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.UUID
import kotlin.coroutines.resume

/**
 * Trainy Pro through Google Play Billing. Port of the iOS `Purchases`
 * (StoreKit 2); the same three products, set up in Play Console with the
 * same IDs:
 *
 * - `in.co.trainy.app.pro.journey`  one-time product, **consumable**: Pro for one trip.
 * - `in.co.trainy.app.pro.season`   subscription (one yearly base plan).
 * - `in.co.trainy.app.pro.lifetime` one-time product, never consumed.
 *
 * Access is worked out on the device like on iOS:
 * - Lifetime and Season Ticket come from the purchases Play still lists
 *   (`queryPurchasesAsync`); a subscription is listed while it is active.
 * - A Journey Pass is consumed (so another can be bought for the next trip)
 *   and its trip token, sent to Play as the obfuscated profile ID, is kept on
 *   the device. Play Billing 8 has no purchase history, so a consumed pass is
 *   remembered here rather than restored from Play.
 */
class Purchases(context: Context) : PurchasesUpdatedListener {
    sealed interface Outcome {
        data object Bought : Outcome
        data object Pending : Outcome
        data object Cancelled : Outcome
        data class Failed(val message: String) : Outcome
    }

    private val prefs = context.applicationContext.getSharedPreferences("purchases", Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    var access by mutableStateOf(ProAccess())
        private set
    var products by mutableStateOf<Map<String, ProductDetails>>(emptyMap())
        private set
    var isLoadingProducts by mutableStateOf(false)
        private set
    /** True when the last attempt to load the fares from Play failed or found none. */
    var productsUnavailable by mutableStateOf(false)
        private set

    private var pendingBuy: CompletableDeferred<Outcome>? = null
    private var pendingJourneyToken: String? = null

    private val client: BillingClient = BillingClient.newBuilder(context.applicationContext)
        .setListener(this)
        .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
        .enableAutoServiceReconnection()
        .build()

    init {
        access = ProAccess(journeyRecords())
        scope.launch {
            refresh()
            loadProducts()
        }
    }

    /** The localised price Play shows for a product ("₹99.00"). */
    fun price(productID: String): String? {
        val details = products[productID] ?: return null
        details.oneTimePurchaseOfferDetails?.let { return it.formattedPrice }
        return details.subscriptionOfferDetails?.firstOrNull()?.pricingPhases?.pricingPhaseList?.lastOrNull()?.formattedPrice
    }

    private suspend fun connect(): Boolean {
        if (client.isReady) return true
        return suspendCancellableCoroutine { cont ->
            client.startConnection(object : BillingClientStateListener {
                override fun onBillingSetupFinished(result: BillingResult) {
                    if (cont.isActive) cont.resume(result.responseCode == BillingClient.BillingResponseCode.OK)
                }
                override fun onBillingServiceDisconnected() {
                    if (cont.isActive) cont.resume(false)
                }
            })
        }
    }

    suspend fun loadProducts() {
        if (isLoadingProducts) return
        isLoadingProducts = true
        try {
            if (!connect()) { productsUnavailable = products.isEmpty(); return }
            val found = mutableMapOf<String, ProductDetails>()
            val inApp = QueryProductDetailsParams.newBuilder().setProductList(
                listOf(ProProduct.journey, ProProduct.lifetime).map {
                    QueryProductDetailsParams.Product.newBuilder().setProductId(it).setProductType(BillingClient.ProductType.INAPP).build()
                }
            ).build()
            client.queryProductDetails(inApp).productDetailsList?.forEach { found[it.productId] = it }
            val subs = QueryProductDetailsParams.newBuilder().setProductList(
                listOf(QueryProductDetailsParams.Product.newBuilder().setProductId(ProProduct.season).setProductType(BillingClient.ProductType.SUBS).build())
            ).build()
            client.queryProductDetails(subs).productDetailsList?.forEach { found[it.productId] = it }
            if (found.isNotEmpty()) products = found
        } catch (_: Exception) {
        } finally {
            productsUnavailable = products.isEmpty()
            isLoadingProducts = false
        }
    }

    /** Reads what Play says this Google account owns, and settles any unfinished purchases. */
    suspend fun refresh() {
        val records = journeyRecords().toMutableList()
        if (connect()) {
            for (type in listOf(BillingClient.ProductType.INAPP, BillingClient.ProductType.SUBS)) {
                val result = client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(type).build())
                if (result.billingResult.responseCode != BillingClient.BillingResponseCode.OK) continue
                for (purchase in result.purchasesList) {
                    if (purchase.purchaseState != Purchase.PurchaseState.PURCHASED) continue
                    settle(purchase)
                    for (id in purchase.products) {
                        when (id) {
                            ProProduct.lifetime -> records += PurchaseRecord(productID = id)
                            // Play lists a subscription only while it is active; it gives no end date, so the
                            // record lasts a day and is renewed at every refresh.
                            ProProduct.season -> records += PurchaseRecord(productID = id, expiration = Instant.now().plus(1, ChronoUnit.DAYS))
                        }
                    }
                }
            }
        }
        // Debug builds only (see MainActivity): Lifetime, for testing Pro before the Play products exist.
        if (BuildConfig.DEBUG && prefs.getBoolean(DEBUG_PRO, false)) records += PurchaseRecord(productID = ProProduct.lifetime)
        access = ProAccess(journeyRecords().let { journeys -> records.filter { it.productID != ProProduct.journey } + journeys })
    }

    fun debugGrant(on: Boolean) {
        if (!BuildConfig.DEBUG) return
        prefs.edit().putBoolean(DEBUG_PRO, on).apply()
        scope.launch { refresh() }
    }

    /** Buys a fare. A Journey Pass needs the trip it is for. */
    suspend fun buy(activity: Activity, productID: String, tripID: String?): Outcome {
        val details = products[productID] ?: return Outcome.Failed("This fare can't be bought right now. Please try again later.")
        if (!connect()) return Outcome.Failed("Google Play couldn't be reached. Check your connection and try again.")
        val params = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(details)
        details.subscriptionOfferDetails?.firstOrNull()?.offerToken?.let { params.setOfferToken(it) }
        val flow = BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(params.build()))
        if (productID == ProProduct.journey) {
            if (tripID == null) return Outcome.Failed("A Journey Pass is bought from the screen of the train it is for.")
            val token = JourneyPass.token(forTrip = tripID).toString()
            pendingJourneyToken = token
            flow.setObfuscatedProfileId(token)
        }
        val deferred = CompletableDeferred<Outcome>()
        pendingBuy = deferred
        val launch = client.launchBillingFlow(activity, flow.build())
        if (launch.responseCode != BillingClient.BillingResponseCode.OK) {
            pendingBuy = null
            return describe(launch)
        }
        return deferred.await()
    }

    override fun onPurchasesUpdated(result: BillingResult, purchases: MutableList<Purchase>?) {
        scope.launch {
            val outcome: Outcome = when (result.responseCode) {
                BillingClient.BillingResponseCode.OK -> {
                    var pending = false
                    purchases.orEmpty().forEach {
                        if (it.purchaseState == Purchase.PurchaseState.PENDING) pending = true
                        else settle(it)
                    }
                    if (pending) Outcome.Pending else Outcome.Bought
                }
                BillingClient.BillingResponseCode.USER_CANCELED -> Outcome.Cancelled
                BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED -> { refresh(); Outcome.Bought }
                else -> describe(result)
            }
            refresh()
            pendingBuy?.complete(outcome)
            pendingBuy = null
        }
    }

    /** Acknowledges a purchase (Play refunds it after three days otherwise), or consumes a Journey Pass after noting its trip. */
    private suspend fun settle(purchase: Purchase) {
        if (purchase.purchaseState != Purchase.PurchaseState.PURCHASED) return
        if (ProProduct.journey in purchase.products) {
            val token = purchase.accountIdentifiers?.obfuscatedProfileId ?: pendingJourneyToken
            if (token != null) rememberJourney(token, purchase.orderId ?: purchase.purchaseToken)
            client.consumePurchase(ConsumeParams.newBuilder().setPurchaseToken(purchase.purchaseToken).build())
        } else if (!purchase.isAcknowledged) {
            client.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(purchase.purchaseToken).build())
        }
    }

    private fun rememberJourney(token: String, order: String) {
        val set = prefs.getStringSet(KEY_JOURNEYS, emptySet()).orEmpty().toMutableSet()
        set += "$token|$order"
        prefs.edit().putStringSet(KEY_JOURNEYS, set).apply()
    }

    private fun journeyRecords(): List<PurchaseRecord> =
        prefs.getStringSet(KEY_JOURNEYS, emptySet()).orEmpty().mapNotNull { entry ->
            runCatching { UUID.fromString(entry.substringBefore('|')) }.getOrNull()
        }.distinct().map { PurchaseRecord(productID = ProProduct.journey, appAccountToken = it) }

    /** Asks Play for this account's purchases again. Returns what to tell the user. */
    suspend fun restore(): Pair<String, String> {
        if (!connect()) return "Couldn't restore" to "Google Play couldn't be reached. Check your connection and try again."
        refresh()
        val access = access
        if (access.lifetime) return "Purchases restored" to "Lifetime is back. Every Pro feature is on."
        if (access.isMember()) return "Purchases restored" to "Your Season Ticket is back. Every Pro feature is on."
        val passes = access.journeyTokens.size
        if (passes > 0) return "Purchases restored" to (if (passes == 1) "1 Journey Pass is on its train." else "$passes Journey Passes are on their trains.")
        return "Nothing to restore" to "No Trainy Pro purchases were found for this Google account."
    }

    private fun describe(result: BillingResult): Outcome.Failed = Outcome.Failed(
        when (result.responseCode) {
            BillingClient.BillingResponseCode.BILLING_UNAVAILABLE -> "Purchases aren't available on this device. Check that Google Play is signed in and up to date."
            BillingClient.BillingResponseCode.ITEM_UNAVAILABLE -> "This fare isn't available in your Google Play country."
            BillingClient.BillingResponseCode.SERVICE_UNAVAILABLE, BillingClient.BillingResponseCode.NETWORK_ERROR, BillingClient.BillingResponseCode.SERVICE_DISCONNECTED ->
                "Google Play couldn't be reached. Check your connection and try again."
            else -> "Google Play couldn't finish this. Please try again in a moment."
        }
    )

    private companion object {
        const val KEY_JOURNEYS = "journeyPasses"
        const val DEBUG_PRO = "debugPro"
    }
}
