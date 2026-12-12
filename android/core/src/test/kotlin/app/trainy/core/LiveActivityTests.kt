package app.trainy.core

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Request
import okio.Buffer
import java.net.URI
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun decodeState(json: String): TrainLiveState = TrainyJson.decodeFromString(TrainLiveState.serializer(), json)

private fun JsonObject.strings(): Map<String, String> = mapValues { it.value.jsonPrimitive.content }

class LiveActivityStateTests {
    companion object {
        /** Exactly what the server puts in `content-state` of a Live Activity push (and the FCM data message). */
        val pushedState = """
        { "status": "running", "delayMinutes": 25, "nextStopName": "Ratlam Jn", "nextStopArrival": 1797017820,
          "destinationArrival": 1797047520, "platform": "3", "progress": 0.42, "updatedAt": 1797012000 }
        """.trimIndent()
    }

    @Test
    fun decodesTheContractWithAPlainDecoder() {
        val state = decodeState(pushedState)
        assertEquals(TrainLiveState.Status.running, state.status)
        assertEquals(25, state.delayMinutes)
        assertEquals("Ratlam Jn", state.nextStopName)
        assertEquals(instantSince1970(1_797_017_820.0), state.nextStopDate)
        assertEquals(instantSince1970(1_797_047_520.0), state.destinationDate)
        assertEquals("3", state.platform)
        assertEquals(0.42, state.progress)
        assertEquals(instantSince1970(1_797_012_000.0), state.updatedDate)
        assertEquals("25m late", state.delayText)
    }

    @Test
    fun roundTripsWithExactlyTheContractKeys() {
        val state = decodeState(pushedState)
        val encoded = TrainyJson.encodeToString(TrainLiveState.serializer(), state)
        val obj = TrainyJson.parseToJsonElement(encoded).jsonObject
        assertEquals(
            setOf("status", "delayMinutes", "nextStopName", "nextStopArrival", "destinationArrival", "platform", "progress", "updatedAt"),
            obj.keys,
        )
        assertEquals("running", obj["status"]?.jsonPrimitive?.content)
        assertEquals(1_797_047_520.0, obj["destinationArrival"]?.jsonPrimitive?.double)
        assertEquals(state, decodeState(encoded))
    }

    @Test
    fun acceptsNullsAndMissingOptionals() {
        val json = """
        { "status": "upcoming", "delayMinutes": 0, "nextStopName": null, "nextStopArrival": null,
          "destinationArrival": 1797047520, "progress": 0, "updatedAt": 1797012000 }
        """.trimIndent()
        val state = decodeState(json)
        assertNull(state.nextStopName)
        assertNull(state.nextStopArrival)
        assertNull(state.platform)
        assertEquals("On time", state.delayText)
        val unknown = json.replace("upcoming", "diverted")
        assertEquals(TrainLiveState.Status.running, decodeState(unknown).status)
    }

    @Test
    fun delayWording() {
        var state = TrainLiveState(
            status = TrainLiveState.Status.running, delayMinutes = 0, nextStopName = null, nextStopArrival = null,
            destinationArrival = 0.0, platform = null, progress = 0.0, updatedAt = 0.0,
        )
        assertEquals("On time", state.delayText)
        state = state.copy(delayMinutes = -3)
        assertEquals("On time", state.delayText)
        state = state.copy(delayMinutes = 65)
        assertEquals("1h 5m late", state.delayText)
        state = state.copy(status = TrainLiveState.Status.cancelled)
        assertEquals("Cancelled", state.delayText)
        assertTrue(state.isFinished)
    }

    @Test
    fun runningTrainOnTheWholeRoute() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val now = Fixtures.date("2026-12-09T22:10:00+05:30")
        val state = TrainLiveState.make(train = train, fromCode = "MMCT", toCode = "NDLS", now = now)
        assertEquals(TrainLiveState.Status.running, state.status)
        assertEquals(0, state.delayMinutes)
        assertEquals("Ratlam Jn", state.nextStopName)
        assertEquals(Fixtures.date("2026-12-10T00:27:00+05:30"), state.nextStopDate)
        assertEquals(Fixtures.date("2026-12-10T08:32:00+05:30"), state.destinationDate)
        assertEquals("3", state.platform)
        assertTrue(state.progress > 0.3 && state.progress < 0.4)
        assertEquals(now.timeIntervalSince1970, state.updatedAt)

        val info = TrainActivityAttributes.make(train = train, fromCode = "MMCT", toCode = "NDLS")
        assertEquals(
            TrainActivityAttributes(
                trainNumber = "12951", trainName = "Mumbai Rajdhani", date = "2026-12-09",
                fromCode = "MMCT", toCode = "NDLS", fromName = "Mumbai Central", toName = "New Delhi",
            ),
            info,
        )
        assertEquals("12951-2026-12-09", info.tripID)
    }

    @Test
    fun runningTrainOnPartOfTheRoute() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val now = Fixtures.date("2026-12-09T22:10:00+05:30")
        val state = TrainLiveState.make(train = train, fromCode = "BRC", toCode = "RTM", now = now)
        assertEquals(TrainLiveState.Status.running, state.status)
        assertEquals("Ratlam Jn", state.nextStopName)
        assertEquals(Fixtures.date("2026-12-10T00:27:00+05:30"), state.destinationDate)
        assertEquals("4", state.platform)
        assertTrue(state.progress > 0.25 && state.progress < 0.35)

        // After Ratlam, that ticket is done even though the train runs on.
        val later = TrainLiveState.make(train = train, fromCode = "MMCT", toCode = "BRC", now = now)
        assertEquals(TrainLiveState.Status.arrived, later.status)
        assertEquals(1.0, later.progress)
        assertNull(later.nextStopName)
    }

    @Test
    fun upcomingTrainShowsWhereYouBoard() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.upcomingTrain)
        val now = Fixtures.date("2026-12-16T09:00:00+05:30")
        val state = TrainLiveState.make(train = train, fromCode = null, toCode = null, now = now)
        assertEquals(TrainLiveState.Status.upcoming, state.status)
        assertEquals("New Delhi", state.nextStopName)
        assertEquals(Fixtures.date("2026-12-18T20:20:00+05:30"), state.nextStopDate)
        assertEquals(Fixtures.date("2026-12-20T13:40:00+05:30"), state.destinationDate)
        assertEquals("5", state.platform)
        assertEquals(0.0, state.progress)
    }

    @Test
    fun essentialsIgnoreTheClock() {
        val a = TrainLiveState(
            status = TrainLiveState.Status.running, delayMinutes = 5, nextStopName = "X", nextStopArrival = 1.0,
            destinationArrival = 2.0, platform = "1", progress = 0.401, updatedAt = 10.0,
        )
        var b = a.copy(updatedAt = 99.0, progress = 0.405)
        assertEquals(a.essentials, b.essentials)
        b = b.copy(delayMinutes = 6)
        assertNotEquals(a.essentials, b.essentials)
    }
}

class WidgetSnapshotTests {
    private fun train(number: String, status: TrainLiveState.Status, departure: Double, arrival: Double): WidgetTrain =
        WidgetTrain(
            info = TrainActivityAttributes(trainNumber = number, trainName = "T", date = "2026-12-09", fromCode = "A", toCode = "B", fromName = "A", toName = "B"),
            departure = departure,
            state = TrainLiveState(
                status = status, delayMinutes = 0, nextStopName = null, nextStopArrival = null,
                destinationArrival = arrival, platform = null, progress = 0.0, updatedAt = 0.0,
            ),
        )

    @Test
    fun picksTheTrainOnItsWayThenTheNextOne() {
        val now = instantSince1970(10_000.0)
        val snapshot = WidgetSnapshot(trains = listOf(
            train("1", TrainLiveState.Status.upcoming, departure = 20_000.0, arrival = 30_000.0),
            train("2", TrainLiveState.Status.upcoming, departure = 15_000.0, arrival = 25_000.0),
            train("3", TrainLiveState.Status.arrived, departure = 1_000.0, arrival = 5_000.0),
        ), writtenAt = 0.0)
        assertEquals("2", snapshot.current(at = now)?.info?.trainNumber)

        val withRunning = snapshot.copy(trains = snapshot.trains + train("4", TrainLiveState.Status.running, departure = 8_000.0, arrival = 12_000.0))
        assertEquals("4", withRunning.current(at = now)?.info?.trainNumber)

        // Written before train 2 left: by 16 000 it is on its way.
        assertEquals("2", snapshot.current(at = instantSince1970(16_000.0))?.info?.trainNumber)
        assertNull(snapshot.current(at = instantSince1970(40_000.0)))
    }

    @Test
    fun buildsFromBackendData() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.upcomingTrain)
        val item = WidgetTrain.make(train = train, fromCode = "NDLS", toCode = "BPL", now = Fixtures.date("2026-12-16T09:00:00+05:30"))
        assertEquals("Bhopal Jn", item.info.toName)
        assertEquals(Fixtures.date("2026-12-18T20:20:00+05:30"), item.departureDate)
        assertEquals(Fixtures.date("2026-12-19T06:40:00+05:30"), item.state.destinationDate)
        val snapshot = WidgetSnapshot(trains = listOf(item), writtenAt = 1.0)
        val decoded = TrainyJson.decodeFromString(WidgetSnapshot.serializer(), TrainyJson.encodeToString(WidgetSnapshot.serializer(), snapshot))
        assertEquals(snapshot, decoded)
    }

    @Test
    fun appGroupFollowsTheBundleID() {
        assertEquals("group.in.co.trainy.app", AppGroup.identifier(bundleID = "in.co.trainy.app"))
        assertEquals("group.in.co.trainy.app", AppGroup.identifier(bundleID = "in.co.trainy.app.widgets"))
        assertEquals("group.XTL-1234ABCD.in.co.trainy.app", AppGroup.identifier(bundleID = "XTL-1234ABCD.in.co.trainy.app.widgets"))
    }
}

class PushRegistrationTests {
    private val base = URI("https://api.example.test")

    private fun bodyOf(request: Request): String {
        val buffer = Buffer()
        request.body!!.writeTo(buffer)
        return buffer.readUtf8()
    }

    @Test
    fun deviceBodyMatchesTheContract() {
        val trips = (0 until 25).map {
            DeviceTrip(trainNumber = "129$it", date = "2026-12-09", fromCode = "MMCT", toCode = "NDLS", pnr = if (it == 0) "8524631907" else null)
        }
        val body = DeviceRegistration(
            environment = PushEnvironment.sandbox, prefs = DevicePrefs(platform = false, delays = true, chart = true, arrival = false), trips = trips,
        )
        assertEquals(20, body.trips.size)
        val obj = TrainyJson.encodeToJsonElement(DeviceRegistration.serializer(), body).jsonObject
        assertEquals(setOf("environment", "prefs", "trips", "friendTrips"), obj.keys)
        assertEquals("sandbox", obj["environment"]?.jsonPrimitive?.content)
        val prefs = obj["prefs"]!!.jsonObject.mapValues { it.value.jsonPrimitive.boolean }
        assertEquals(mapOf("platform" to false, "delays" to true, "chart" to true, "arrival" to false, "journey" to false), prefs)
        assertTrue(obj["friendTrips"]!!.jsonArray.isEmpty())
        val list = obj["trips"]!!.jsonArray.map { it.jsonObject }
        assertEquals(setOf("trainNumber", "date", "fromCode", "toCode", "pnr"), list[0].keys)
        assertEquals("8524631907", list[0]["pnr"]?.jsonPrimitive?.content)
        assertEquals(JsonNull, list[1]["pnr"])
        assertTrue(body.isWorthSending)
        assertFalse(
            DeviceRegistration(
                environment = PushEnvironment.production, prefs = DevicePrefs(platform = false, delays = false, chart = false, arrival = false), trips = trips,
            ).isWorthSending,
        )
    }

    @Test
    fun platformAccessIsSentPerTrip() {
        val trips = listOf(
            DeviceTrip(trainNumber = "12951", date = "2026-12-09", fromCode = "MMCT", toCode = "NDLS", pnr = null, platform = true),
            DeviceTrip(trainNumber = "12002", date = "2026-12-09", fromCode = "NDLS", toCode = "RKMP", pnr = null, platform = false),
        )
        val body = DeviceRegistration(
            environment = PushEnvironment.production, prefs = DevicePrefs(platform = true, delays = true, chart = false, arrival = false), trips = trips,
        )
        val obj = TrainyJson.encodeToJsonElement(DeviceRegistration.serializer(), body).jsonObject
        val list = obj["trips"]!!.jsonArray.map { it.jsonObject }
        assertEquals(setOf("trainNumber", "date", "fromCode", "toCode", "pnr", "platform"), list[0].keys)
        assertEquals(listOf(true, false), list.map { it["platform"]?.jsonPrimitive?.booleanOrNull })
    }

    @Test
    fun endpoints() = runTest {
        val stub = StubTransport(ByteArray(0), status = 204)
        val api = TrainyAPI(baseURL = base, transport = stub)
        val token = PushToken.hex(byteArrayOf(0x0a, 0xff.toByte(), 0x10))
        assertEquals("0aff10", token)
        api.registerDevice(
            token = token,
            DeviceRegistration(environment = PushEnvironment.production, prefs = DevicePrefs(platform = true, delays = true, chart = true, arrival = true), trips = emptyList()),
        )
        api.unregisterDevice(token = token)
        api.registerLiveActivity(
            token = "abcd",
            LiveActivityRegistration(environment = PushEnvironment.production, deviceToken = token, trainNumber = "12951", date = "2026-12-09", fromCode = "MMCT", toCode = "NDLS"),
        )
        api.unregisterLiveActivity(token = "abcd")
        val trips = (0 until 25).map { ActivityTrip(trainNumber = "129$it", date = "2026-12-09", fromCode = "MMCT", toCode = "NDLS") }
        api.registerStartToken(token = "beef", StartTokenRegistration(environment = PushEnvironment.sandbox, deviceToken = token, trips = trips))
        api.unregisterStartToken(token = "beef")
        assertEquals(
            listOf(
                "PUT /v1/devices/0aff10", "DELETE /v1/devices/0aff10",
                "PUT /v1/live-activities/abcd", "DELETE /v1/live-activities/abcd",
                "PUT /v1/live-activities/start-tokens/beef", "DELETE /v1/live-activities/start-tokens/beef",
            ),
            stub.requests.map { "${it.method} ${it.url.encodedPath}" },
        )
        val live = TrainyJson.parseToJsonElement(bodyOf(stub.requests[2])).jsonObject.strings()
        assertEquals(
            mapOf("environment" to "production", "deviceToken" to "0aff10", "trainNumber" to "12951", "date" to "2026-12-09", "fromCode" to "MMCT", "toCode" to "NDLS"),
            live,
        )
        val start = TrainyJson.parseToJsonElement(bodyOf(stub.requests[4])).jsonObject
        assertEquals(setOf("environment", "deviceToken", "trips"), start.keys)
        val startTrips = start["trips"]!!.jsonArray.map { it.jsonObject.strings() }
        assertEquals(20, startTrips.size)
        assertEquals(mapOf("trainNumber" to "1290", "date" to "2026-12-09", "fromCode" to "MMCT", "toCode" to "NDLS"), startTrips[0])
        assertEquals("1290-2026-12-09", trips[0].tripID)
    }

    /**
     * The `attributes` and `content-state` a push-to-start push carries, as the
     * server writes them (backend/test/push/watcher.test.ts), decoded the way
     * the app decodes the FCM data message.
     */
    @Test
    fun pushToStartPayloadDecodes() {
        val attributes = """
        { "trainNumber": "12951", "trainName": "Mumbai Rajdhani", "date": "2026-12-09", "fromCode": "MMCT",
          "toCode": "NDLS", "fromName": "Mumbai Central", "toName": "New Delhi" }
        """.trimIndent()
        val info = TrainyJson.decodeFromString(TrainActivityAttributes.serializer(), attributes)
        assertEquals(
            TrainActivityAttributes(
                trainNumber = "12951", trainName = "Mumbai Rajdhani", date = "2026-12-09",
                fromCode = "MMCT", toCode = "NDLS", fromName = "Mumbai Central", toName = "New Delhi",
            ),
            info,
        )
        assertEquals("12951-2026-12-09", info.tripID)
        val keys = TrainyJson.encodeToJsonElement(TrainActivityAttributes.serializer(), info).jsonObject.keys
        assertEquals(setOf("trainNumber", "trainName", "date", "fromCode", "toCode", "fromName", "toName"), keys)

        val state = """
        { "status": "upcoming", "delayMinutes": 0, "nextStopName": "Mumbai Central", "nextStopArrival": 1796817600,
          "destinationArrival": 1796872920, "platform": null, "progress": 0, "updatedAt": 1796821200 }
        """.trimIndent()
        val decoded = decodeState(state)
        assertEquals(TrainLiveState.Status.upcoming, decoded.status)
        assertNull(decoded.platform)
        assertEquals(1796817600.0, decoded.nextStopArrival)
    }

    @Test
    fun tripReferences() {
        val ref = PushTripRef.fromUserInfo(mapOf("aps" to mapOf("alert" to "x"), "trip" to mapOf("trainNumber" to "12951", "date" to "2026-12-09")))
        assertNotNull(ref)
        assertEquals("12951-2026-12-09", ref.tripID)
        assertNull(PushTripRef.fromUserInfo(mapOf("aps" to emptyMap<String, Any>())))
        assertEquals("trainy://train/12951/2026-12-09", ref.url.toString())
        assertEquals(ref, PushTripRef.fromUrl(ref.url))
        assertNull(PushTripRef.fromUrl(URI("https://trainy.co.in/train/1/2")))
    }
}
