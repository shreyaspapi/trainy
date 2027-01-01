@file:OptIn(ExperimentalSerializationApi::class)

package app.trainy.core

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.KeepGeneratedSerializer
import kotlinx.serialization.Serializable

/** A Trainy account (Sign in with Apple). */
@Serializable
data class AccountDTO(
    val id: String,
    val createdAt: String,
    /**
     * Where Trainy may reply to the user's support requests: typed in the app,
     * or else shared through Sign in with Apple. Missing from older servers.
     */
    val email: String? = null,
)

@Serializable(with = ContactEmailRequest.Serializer::class)
@KeepGeneratedSerializer
internal data class ContactEmailRequest(val email: String?) {
    // `"email": null` removes it, so the key is always sent.
    internal object Serializer : NullsKeptSerializer<ContactEmailRequest>(generatedSerializer(), setOf("email"))
}

@Serializable
data class SessionDTO(
    val token: String,
    val account: AccountDTO,
    val isNew: Boolean,
)

@Serializable(with = SyncTripDTO.Serializer::class)
@KeepGeneratedSerializer
data class SyncTripDTO(
    var trainNumber: String,
    var date: String,
    var pnr: String?,
) {
    val id: String get() = "$trainNumber-$date"

    // The server wants `"pnr": null`, not a missing key.
    internal object Serializer : NullsKeptSerializer<SyncTripDTO>(generatedSerializer(), setOf("pnr"))
}

@Serializable
data class SyncFriendTrainDTO(
    var id: String,
    var name: String,
    var trainNumber: String,
    var date: String,
    var fromCode: String,
    var toCode: String,
)

@Serializable
data class SyncShareDTO(
    var code: String,
    var key: String,
)

/** Everything kept for a signed-in user so it follows them to a new phone. */
@Serializable(with = SyncDataDTO.Serializer::class)
@KeepGeneratedSerializer
data class SyncDataDTO(
    var name: String,
    var savedTrips: List<SyncTripDTO>,
    var friendCodes: List<String>,
    var friendTrains: List<SyncFriendTrainDTO>,
    var pastTrips: List<PastTrip>,
    var myShare: SyncShareDTO?,
) {
    // The server wants `"myShare": null`, not a missing key.
    internal object Serializer : NullsKeptSerializer<SyncDataDTO>(generatedSerializer(), setOf("myShare"))

    fun trimmed(): SyncDataDTO = copy(
        name = name.prefix(utf16 = 40),
        savedTrips = savedTrips.takeLast(maxTrips),
        friendCodes = friendCodes.takeLast(maxFriends),
        friendTrains = friendTrains.takeLast(maxFriends),
        pastTrips = pastTrips.take(maxPastTrips),
    )

    companion object {
        /** The server's limits; anything beyond is dropped, oldest first. */
        const val maxTrips = 200
        const val maxFriends = 200
        const val maxPastTrips = 3000

        /**
         * What a phone that was used signed out and a signed-in account become
         * together: nothing on either side is lost. A train in both keeps the
         * PNR from whichever has one; this phone's name and share win when set.
         */
        fun merge(local: SyncDataDTO, remote: SyncDataDTO?): SyncDataDTO {
            if (remote == null) return local.trimmed()

            val trips = remote.savedTrips.toMutableList()
            for (trip in local.savedTrips) {
                val index = trips.indexOfFirst { it.id == trip.id }
                if (index >= 0) {
                    if (trip.pnr != null) trips[index] = trips[index].copy(pnr = trip.pnr)
                } else {
                    trips.add(trip)
                }
            }

            val codes = remote.friendCodes.toMutableList()
            for (code in local.friendCodes) if (code !in codes) codes.add(code)

            val friendTrains = remote.friendTrains.toMutableList()
            for (train in local.friendTrains) {
                if (friendTrains.none { it.id == train.id }) friendTrains.add(train)
            }

            // This phone's copy of a journey wins: its route line is the full one.
            val past = local.pastTrips.toMutableList()
            for (trip in remote.pastTrips) if (past.none { it.id == trip.id }) past.add(trip)
            past.sortByDescending { it.date }

            return SyncDataDTO(
                name = if (local.name.trimmingWhitespaces().isEmpty()) remote.name else local.name,
                savedTrips = trips,
                friendCodes = codes,
                friendTrains = friendTrains,
                pastTrips = past,
                myShare = local.myShare ?: remote.myShare,
            ).trimmed()
        }
    }
}

fun PastTrip.thinnedForSync(): PastTrip {
    val route = route ?: return this
    if (route.size <= PastTrip.syncRoutePoints) return this
    val last = route.size - 1
    return copy(route = (0 until PastTrip.syncRoutePoints).map { route[it * last / (PastTrip.syncRoutePoints - 1)] })
}

@Serializable
data class SyncedDTO(
    val data: SyncDataDTO?,
    val updatedAt: String?,
)

@Serializable
private data class AppleSignInRequest(
    val identityToken: String,
    val authorizationCode: String?,
)

suspend fun TrainyAPI.signInWithApple(identityToken: String, authorizationCode: String?): SessionDTO =
    send(
        "POST", "v1/auth/apple", AppleSignInRequest(identityToken, authorizationCode), AppleSignInRequest.serializer(),
        SessionDTO.serializer(),
    )

suspend fun TrainyAPI.account(token: String): AccountDTO =
    send("GET", "v1/me", AccountDTO.serializer(), token = token)

/** Sets the email to reply to for support; `null` removes it. */
suspend fun TrainyAPI.setEmail(email: String?, token: String): AccountDTO =
    send("PUT", "v1/me/email", ContactEmailRequest(email), ContactEmailRequest.serializer(), AccountDTO.serializer(), token = token)

suspend fun TrainyAPI.syncedData(token: String): SyncedDTO =
    send("GET", "v1/me/data", SyncedDTO.serializer(), token = token)

suspend fun TrainyAPI.saveData(data: SyncDataDTO, token: String): SyncedDTO =
    send("PUT", "v1/me/data", data, SyncDataDTO.serializer(), SyncedDTO.serializer(), token = token)

suspend fun TrainyAPI.signOut(token: String) =
    sendEmpty("POST", "v1/auth/signout", token = token)

suspend fun TrainyAPI.deleteAccount(token: String) =
    sendEmpty("DELETE", "v1/me", token = token)
