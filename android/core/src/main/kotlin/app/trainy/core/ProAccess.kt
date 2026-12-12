package app.trainy.core

import java.nio.ByteBuffer
import java.security.MessageDigest
import java.time.Instant
import java.util.UUID

/** The store products that unlock Trainy Pro. */
object ProProduct {
    /** Consumable: Pro for one saved train, from booking to arrival. */
    const val journey = "in.co.trainy.app.pro.journey"

    /** Auto-renewable subscription, one year. */
    const val season = "in.co.trainy.app.pro.season"

    /** Non-consumable. */
    const val lifetime = "in.co.trainy.app.pro.lifetime"

    val all = listOf(journey, season, lifetime)
}

/** One store transaction, reduced to what decides access. */
data class PurchaseRecord(
    val productID: String,
    val appAccountToken: UUID? = null,
    val expiration: Instant? = null,
    val revoked: Boolean = false,
)

/**
 * What the user's purchases unlock.
 *
 * A member (an active Season Ticket, or Lifetime) gets everything. A Journey
 * Pass unlocks the per-train features for the one trip its token names.
 */
data class ProAccess(
    var lifetime: Boolean = false,
    /** The latest end of a Season Ticket period that wasn't refunded. */
    var seasonUntil: Instant? = null,
    /** Tokens of the Journey Passes bought, one per trip. */
    var journeyTokens: Set<UUID> = emptySet(),
) {
    constructor(records: List<PurchaseRecord>) : this() {
        for (record in records) {
            if (record.revoked) continue
            when (record.productID) {
                ProProduct.lifetime -> lifetime = true
                ProProduct.season -> {
                    val end = record.expiration
                    if (end != null && end > (seasonUntil ?: distantPast)) seasonUntil = end
                }
                ProProduct.journey -> record.appAccountToken?.let { journeyTokens = journeyTokens + it }
                else -> {}
            }
        }
    }

    fun isMember(at: Instant = Instant.now()): Boolean =
        lifetime || (seasonUntil?.let { it > at } ?: false)

    /**
     * True when Pro is unlocked for this trip. `tripID` null asks about
     * features that aren't tied to one train, which need membership.
     */
    fun hasPro(tripID: String?, at: Instant = Instant.now()): Boolean {
        if (isMember(at)) return true
        if (tripID == null) return false
        return JourneyPass.token(forTrip = tripID) in journeyTokens
    }
}

/**
 * What Google Play last confirmed this account owns, kept on the device so
 * Lifetime and a Season Ticket stay on when Play can't be reached (offline,
 * or Play services busy). Journey Passes are kept apart: they are consumed.
 */
data class PlayEntitlements(
    val lifetime: Boolean = false,
    /** When Play last listed an active Season Ticket. */
    val seasonSeenAt: Instant? = null,
) {
    /** The records these give. A Season Ticket counts for [seasonGrace] after Play last listed it. */
    fun records(): List<PurchaseRecord> = buildList {
        if (lifetime) add(PurchaseRecord(productID = ProProduct.lifetime))
        seasonSeenAt?.let { add(PurchaseRecord(productID = ProProduct.season, expiration = it.plusSeconds(seasonGrace))) }
    }

    /**
     * After asking Play: the products it listed as bought, one list per
     * product type, or null for a type whose query failed, which keeps what
     * was known for it.
     */
    fun updated(inApp: Collection<String>?, subs: Collection<String>?, now: Instant): PlayEntitlements = PlayEntitlements(
        lifetime = if (inApp == null) lifetime else ProProduct.lifetime in inApp,
        seasonSeenAt = when {
            subs == null -> seasonSeenAt
            ProProduct.season in subs -> now
            else -> null
        },
    )

    companion object {
        /** Play lists a subscription only while it is active and gives no end date: a week offline is allowed for. */
        const val seasonGrace: Long = 7 * 86_400L
    }
}

object JourneyPass {
    /**
     * The `appAccountToken` that ties a Journey Pass to one trip: the first
     * 16 bytes of SHA-256("trainy-journey:" + trip id), marked as a
     * version 8 (custom) UUID. The same trip always gives the same token,
     * so a pass restored on another phone still finds its train.
     */
    fun token(forTrip: String): UUID {
        val bytes = SHA256Digest.hash("trainy-journey:$forTrip".toByteArray(Charsets.UTF_8)).copyOf(16)
        bytes[6] = ((bytes[6].toInt() and 0x0F) or 0x80).toByte()
        bytes[8] = ((bytes[8].toInt() and 0x3F) or 0x80).toByte()
        val buffer = ByteBuffer.wrap(bytes)
        return UUID(buffer.long, buffer.long)
    }
}

/**
 * SHA-256. The Swift writes it out because CryptoKit isn't available on
 * Linux; every JVM has it in `MessageDigest`.
 */
internal object SHA256Digest {
    fun hash(message: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(message)
}
