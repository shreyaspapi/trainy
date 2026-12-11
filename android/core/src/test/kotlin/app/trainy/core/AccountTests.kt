package app.trainy.core

import kotlinx.coroutines.test.runTest
import java.net.URI
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

class AccountTests {
    private val base = URI("http://example.test:8787")

    private fun past(number: String, date: String, points: Int = 2): PastTrip =
        PastTrip(
            number = number, name = "Train $number", fromCode = "MMCT", toCode = "NDLS", fromCity = "Mumbai", toCity = "New Delhi",
            date = date, distanceKm = 1384, durationMinutes = 960, delayMinutes = 10, classCode = "3A",
            route = (0 until points).map { Coordinate(latitude = 19 + it.toDouble() / 100, longitude = 72 + it.toDouble() / 100) },
        )

    private fun data(
        name: String = "",
        trips: List<SyncTripDTO> = emptyList(),
        codes: List<String> = emptyList(),
        friendTrains: List<SyncFriendTrainDTO> = emptyList(),
        past: List<PastTrip> = emptyList(),
        share: SyncShareDTO? = null,
    ): SyncDataDTO =
        SyncDataDTO(name = name, savedTrips = trips, friendCodes = codes, friendTrains = friendTrains, pastTrips = past, myShare = share)

    @Test
    fun mergeWithNothingOnTheServerKeepsThisPhone() {
        val local = data(name = "Shreyas", trips = listOf(SyncTripDTO(trainNumber = "12951", date = "2026-12-12", pnr = null)))
        assertEquals(local, SyncDataDTO.merge(local = local, remote = null))
    }

    @Test
    fun mergeLosesNothingFromEitherSide() {
        val local = data(
            name = "",
            trips = listOf(SyncTripDTO("12951", "2026-12-12", "8524631907"), SyncTripDTO("12002", "2026-12-14", null)),
            codes = listOf("AAAAAA", "BBBBBB"),
            friendTrains = listOf(SyncFriendTrainDTO(id = "f2", name = "Appa", trainNumber = "12627", date = "2026-12-15", fromCode = "SBC", toCode = "NDLS")),
            past = listOf(past("12951", "2026-11-01", points = 500)),
        )
        val remote = data(
            name = "Shreyas",
            trips = listOf(SyncTripDTO("12951", "2026-12-12", null), SyncTripDTO("22436", "2026-12-20", null)),
            codes = listOf("BBBBBB", "CCCCCC"),
            friendTrains = listOf(SyncFriendTrainDTO(id = "f1", name = "Amma", trainNumber = "12002", date = "2026-12-13", fromCode = "NDLS", toCode = "RKMP")),
            past = listOf(past("12951", "2026-11-01", points = 64), past("22436", "2026-11-20")),
            share = SyncShareDTO(code = "K7Q2MX", key = "k".repeat(43)),
        )
        val merged = SyncDataDTO.merge(local = local, remote = remote)
        assertEquals("Shreyas", merged.name)
        assertEquals(listOf("12951-2026-12-12", "22436-2026-12-20", "12002-2026-12-14"), merged.savedTrips.map { it.id })
        assertEquals("8524631907", merged.savedTrips[0].pnr)
        assertEquals(listOf("BBBBBB", "CCCCCC", "AAAAAA"), merged.friendCodes)
        assertEquals(listOf("f1", "f2"), merged.friendTrains.map { it.id })
        assertEquals(listOf("22436-2026-11-20", "12951-2026-11-01"), merged.pastTrips.map { it.id })
        // This phone's copy of a shared journey wins, with its full route.
        assertEquals(500, merged.pastTrips.lastOrNull()?.route?.size)
        assertEquals("K7Q2MX", merged.myShare?.code)
    }

    @Test
    fun thisPhonesNameAndShareWin() {
        val mine = SyncShareDTO(code = "MINE22", key = "m".repeat(43))
        val merged = SyncDataDTO.merge(
            local = data(name = "Shreyas P", share = mine),
            remote = data(name = "Shreyas", share = SyncShareDTO(code = "THEIRS", key = "t".repeat(43))),
        )
        assertEquals("Shreyas P", merged.name)
        assertEquals(mine, merged.myShare)
    }

    @Test
    fun routesAreThinnedForSync() {
        val long = past("12951", "2026-11-01", points = 1000)
        val thin = long.thinnedForSync()
        assertEquals(PastTrip.syncRoutePoints, thin.route?.size)
        assertEquals(long.route?.first(), thin.route?.first())
        assertEquals(long.route?.last(), thin.route?.last())
        assertEquals(10, past("1", "2026-11-01", points = 10).thinnedForSync().route?.size)
    }

    @Test
    fun missingValuesAreSentAsNull() {
        val json = TrainyJson.encodeToString(
            SyncDataDTO.serializer(),
            data(trips = listOf(SyncTripDTO(trainNumber = "12951", date = "2026-12-12", pnr = null))),
        )
        assertTrue(json.contains(""""pnr":null"""), json)
        assertTrue(json.contains(""""myShare":null"""), json)
    }

    @Test
    fun accountCallsCarryTheSession() = runTest {
        val session = """{"data":{"token":"tok","account":{"id":"8f1c2d9e-1111-4222-8333-444455556666","createdAt":"2026-12-10T12:00:00+05:30"},"isNew":true}}"""
        val signIn = StubTransport(session.toByteArray())
        val created = TrainyAPI(baseURL = base, transport = signIn).signInWithApple(identityToken = "id-token", authorizationCode = "code")
        assertTrue(created.isNew)
        assertEquals("/v1/auth/apple", signIn.requests.firstOrNull()?.url?.encodedPath)
        assertNull(signIn.requests.firstOrNull()?.header("Authorization"))

        val synced = StubTransport("""{"data":{"data":null,"updatedAt":null}}""".toByteArray())
        val empty = TrainyAPI(baseURL = base, transport = synced).syncedData(token = "tok")
        assertNull(empty.data)
        assertEquals("Bearer tok", synced.requests.firstOrNull()?.header("Authorization"))

        val gone = StubTransport("""{"error":{"code":"unauthorized","message":"Please sign in again."}}""".toByteArray(), status = 401)
        try {
            TrainyAPI(baseURL = base, transport = gone).account(token = "old")
            fail("Expected unauthorized")
        } catch (error: APIError) {
            assertEquals(APIError.Kind.unauthorized, error.kind)
        }

        val deleting = StubTransport(ByteArray(0), status = 204)
        TrainyAPI(baseURL = base, transport = deleting).deleteAccount(token = "tok")
        assertEquals("DELETE", deleting.requests.firstOrNull()?.method)
        assertEquals("/v1/me", deleting.requests.firstOrNull()?.url?.encodedPath)
    }
}
