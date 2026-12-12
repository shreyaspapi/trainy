package app.trainy.core

import kotlinx.serialization.DeserializationStrategy
import okhttp3.Request
import java.time.Instant

/**
 * JSON written the way the backend contract describes it, so these tests
 * also check that the app can read what the backend sends.
 */
object Fixtures {
    /** 12951 on 9 Dec 2026: left Mumbai at 17:00, now between Vadodara and Ratlam. */
    val runningTrain = """
    {
      "number": "12951", "name": "Mumbai Rajdhani", "date": "2026-12-09",
      "from": { "code": "MMCT", "name": "Mumbai Central" }, "to": { "code": "NDLS", "name": "New Delhi" },
      "distanceKm": 1386, "durationMinutes": 932,
      "stops": [
        { "code": "MMCT", "name": "Mumbai Central", "lat": 18.97, "lon": 72.82, "distanceKm": 0, "day": 1,
          "scheduledArrival": null, "scheduledDeparture": "2026-12-09T17:00:00+05:30",
          "expectedArrival": null, "expectedDeparture": "2026-12-09T17:00:00+05:30",
          "delayMinutes": 0, "platform": "5", "status": "departed" },
        { "code": "BRC", "name": "Vadodara Jn", "lat": 22.31, "lon": 73.18, "distanceKm": 392, "day": 1,
          "scheduledArrival": "2026-12-09T21:00:00+05:30", "scheduledDeparture": "2026-12-09T21:06:00+05:30",
          "expectedArrival": "2026-12-09T21:04:00+05:30", "expectedDeparture": "2026-12-09T21:10:00+05:30",
          "delayMinutes": 4, "platform": "1", "status": "departed" },
        { "code": "RTM", "name": "Ratlam Jn", "lat": 23.33, "lon": 75.04, "distanceKm": 653, "day": 2,
          "scheduledArrival": "2026-12-10T00:25:00+05:30", "scheduledDeparture": "2026-12-10T00:28:00+05:30",
          "expectedArrival": "2026-12-10T00:27:00+05:30", "expectedDeparture": "2026-12-10T00:30:00+05:30",
          "delayMinutes": 2, "platform": "4", "status": "next" },
        { "code": "NDLS", "name": "New Delhi", "lat": 28.64, "lon": 77.22, "distanceKm": 1386, "day": 2,
          "scheduledArrival": "2026-12-10T08:32:00+05:30", "scheduledDeparture": null,
          "expectedArrival": "2026-12-10T08:32:00+05:30", "expectedDeparture": null,
          "delayMinutes": 0, "platform": "3", "status": "upcoming" }
      ],
      "route": [[72.82, 18.97], [73.18, 22.31], [73.61, 22.78], [75.04, 23.33], [77.22, 28.64]],
      "live": { "status": "running", "lat": 22.78, "lon": 73.61, "speedKmh": 118, "delayMinutes": 0,
                "lastStationCode": "BRC", "nextStationCode": "RTM", "description": "Near Godhra",
                "updatedAt": "2026-12-09T22:09:00+05:30" },
      "formation": ["ENG", "A1", "B4", "B3"]
    }
    """.trimIndent()

    /** The same train two days before it leaves. */
    val upcomingTrain = """
    {
      "number": "12628", "name": "Karnataka Express", "date": "2026-12-18",
      "from": { "code": "NDLS", "name": "New Delhi" }, "to": { "code": "SBC", "name": "KSR Bengaluru" },
      "distanceKm": 2392, "durationMinutes": 2480,
      "stops": [
        { "code": "NDLS", "name": "New Delhi", "lat": 28.64, "lon": 77.22, "distanceKm": 0, "day": 1,
          "scheduledArrival": null, "scheduledDeparture": "2026-12-18T20:20:00+05:30",
          "expectedArrival": null, "expectedDeparture": null,
          "delayMinutes": null, "platform": "5", "status": "next" },
        { "code": "BPL", "name": "Bhopal Jn", "lat": 23.27, "lon": 77.41, "distanceKm": 701, "day": 2,
          "scheduledArrival": "2026-12-19T06:40:00+05:30", "scheduledDeparture": "2026-12-19T06:45:00+05:30",
          "expectedArrival": null, "expectedDeparture": null,
          "delayMinutes": null, "platform": null, "status": "upcoming" },
        { "code": "SBC", "name": "KSR Bengaluru", "lat": 12.98, "lon": 77.57, "distanceKm": 2392, "day": 3,
          "scheduledArrival": "2026-12-20T13:40:00+05:30", "scheduledDeparture": null,
          "expectedArrival": null, "expectedDeparture": null,
          "delayMinutes": null, "platform": "8", "status": "upcoming" }
      ],
      "route": [],
      "live": { "status": "not_started", "lat": null, "lon": null, "speedKmh": null, "delayMinutes": 0,
                "lastStationCode": null, "nextStationCode": "NDLS", "description": null, "updatedAt": null },
      "formation": []
    }
    """.trimIndent()

    val confirmedPNR = """
    { "pnr": "8524631907", "trainNumber": "12951", "trainName": "Mumbai Rajdhani", "date": "2026-12-09",
      "from": { "code": "MMCT", "name": "Mumbai Central" }, "to": { "code": "NDLS", "name": "New Delhi" },
      "boarding": { "code": "MMCT", "name": "Mumbai Central" },
      "classCode": "3A", "className": "AC 3 Tier", "chartPrepared": true, "fare": 3085,
      "passengers": [ { "index": 1, "bookingStatus": "CNF", "currentStatus": "CNF", "coach": "B4", "berth": 23,
                        "berthType": "Side Lower", "confirmed": true } ],
      "confirmationChance": null }
    """.trimIndent()

    val waitlistPNR = """
    { "pnr": "2457719036", "trainNumber": "12628", "trainName": "Karnataka Express", "date": "2026-12-18",
      "from": { "code": "NDLS", "name": "New Delhi" }, "to": { "code": "SBC", "name": "KSR Bengaluru" },
      "boarding": null,
      "classCode": "3A", "className": "AC 3 Tier", "chartPrepared": false, "fare": 2385,
      "passengers": [
        { "index": 1, "bookingStatus": "WL 14", "currentStatus": "WL 12", "coach": null, "berth": null, "berthType": null, "confirmed": false },
        { "index": 2, "bookingStatus": "WL 15", "currentStatus": "WL 13", "coach": null, "berth": null, "berthType": null, "confirmed": false }
      ],
      "confirmationChance": 0.82 }
    """.trimIndent()

    /** A ticket that only covers Vadodara → Ratlam of the running train. */
    val midRoutePNR = """
    { "pnr": "1112223334", "trainNumber": "12951", "trainName": "Mumbai Rajdhani", "date": "2026-12-09",
      "from": { "code": "BRC", "name": "Vadodara Jn" }, "to": { "code": "RTM", "name": "Ratlam Jn" },
      "boarding": { "code": "BRC", "name": "Vadodara Jn" },
      "classCode": "2A", "className": "AC 2 Tier", "chartPrepared": true, "fare": null,
      "passengers": [ { "index": 1, "bookingStatus": "CNF", "currentStatus": "CNF", "coach": "A1", "berth": 7,
                        "berthType": null, "confirmed": true } ],
      "confirmationChance": null }
    """.trimIndent()

    val board = """
    { "station": { "code": "NDLS", "name": "New Delhi" },
      "rows": [
        { "trainNumber": "12314", "trainName": "Sealdah Rajdhani", "scheduledTime": "2026-12-09T16:25:00+05:30",
          "expectedTime": "2026-12-09T16:25:00+05:30", "delayMinutes": 0, "platform": "12",
          "origin": { "code": "NDLS", "name": "New Delhi" }, "destination": { "code": "SDAH", "name": "Sealdah" }, "status": "boarding" },
        { "trainNumber": "12005", "trainName": "Kalka Shatabdi", "scheduledTime": "2026-12-09T17:15:00+05:30",
          "expectedTime": "2026-12-09T17:40:00+05:30", "delayMinutes": 25, "platform": "2",
          "origin": { "code": "NDLS", "name": "New Delhi" }, "destination": { "code": "KLK", "name": "Kalka" }, "status": "late" },
        { "trainNumber": "12280", "trainName": "Taj Express", "scheduledTime": "2026-12-09T17:55:00+05:30",
          "expectedTime": null, "delayMinutes": null, "platform": "4",
          "origin": { "code": "NDLS", "name": "New Delhi" }, "destination": { "code": "VGLJ", "name": "Jhansi" }, "status": "cancelled" },
        { "trainNumber": "12302", "trainName": "Howrah Rajdhani", "scheduledTime": "2026-12-09T16:50:00+05:30",
          "expectedTime": null, "delayMinutes": null, "platform": null,
          "origin": null, "destination": { "code": "HWH", "name": "Howrah Jn" }, "status": "on_time" }
      ] }
    """.trimIndent()

    val between = """
    [
      { "number": "22210", "name": "Mumbai Duronto", "startDate": "2026-12-14", "departure": "2026-12-15T23:10:00+05:30", "arrival": "2026-12-16T15:55:00+05:30",
        "durationMinutes": 1005, "averageDelayMinutes": 10, "classes": [ { "code": "3A", "status": "AVL 18", "fare": 2560 } ] },
      { "number": "12904", "name": "Golden Temple Mail", "departure": "2026-12-15T07:20:00+05:30", "arrival": "2026-12-16T05:05:00+05:30",
        "durationMinutes": null, "averageDelayMinutes": 35,
        "classes": [ { "code": "SL", "status": "RAC 14", "fare": 645 }, { "code": "1A", "status": null, "fare": null } ] },
      { "number": "12952", "name": "Mumbai Rajdhani", "departure": "2026-12-15T16:55:00+05:30", "arrival": "2026-12-16T08:35:00+05:30",
        "durationMinutes": 940, "averageDelayMinutes": null, "classes": [] }
    ]
    """.trimIndent()

    val punctuality = """
    { "averageDelayMinutes": 12.4, "onTimePercent": 71,
      "stations": [ { "code": "RTM", "name": "Ratlam Jn", "averageDelayMinutes": 9.2 }, { "code": "KOTA", "name": "Kota Jn", "averageDelayMinutes": 14 } ],
      "recentRuns": [ { "date": "2026-12-07", "delayMinutes": 0 }, { "date": "2026-12-08", "delayMinutes": 31 } ],
      "disruptions": [ { "title": "Diverted", "detail": "Runs via Nagda on 12 Dec." } ] }
    """.trimIndent()

    val share = """
    { "code": "K7Q2MX", "name": "Aarav Mehta",
      "trips": [{ "trainNumber": "12951", "date": "2026-12-09", "fromCode": "MMCT", "toCode": "NDLS" },
                { "trainNumber": "12002", "date": "2026-12-20", "fromCode": "NDLS", "toCode": "RKMP" }],
      "createdAt": "2026-12-09T10:00:00+05:30", "updatedAt": "2026-12-09T10:00:00+05:30" }
    """.trimIndent()

    val createdShare = """
    { "code": "K7Q2MX", "name": "Aarav Mehta",
      "trips": [{ "trainNumber": "12951", "date": "2026-12-09", "fromCode": "MMCT", "toCode": "NDLS" }],
      "createdAt": "2026-12-09T10:00:00+05:30", "updatedAt": "2026-12-09T10:00:00+05:30",
      "key": "0123456789abcdefghijklmnopqrstuvwxyzABCDEFG" }
    """.trimIndent()

    fun <T> decode(type: DeserializationStrategy<T>, json: String): T =
        TrainyAPI.decoder.decodeFromString(type, json)

    fun date(iso: String): Instant = TrainyAPI.parseDate(iso)!!

    fun envelope(payload: String): ByteArray =
        """{ "data": $payload, "meta": { "source": "sample", "fetchedAt": "2026-12-09T22:10:00+05:30", "cached": false, "stale": false } }"""
            .toByteArray()
}

/** Answers every request with a prepared reply and remembers what was asked. */
class StubTransport(data: ByteArray = ByteArray(0), status: Int = 200) : HTTPTransport {
    var reply = TransportResponse(data, status)
    var failure: Exception? = null
    val requests = mutableListOf<Request>()

    override suspend fun send(request: Request, timeout: TimeInterval): TransportResponse {
        requests.add(request)
        failure?.let { throw it }
        return reply
    }
}
