package app.trainy.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationStrategy
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.serializer
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.net.URI
import java.time.Instant
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeFormatterBuilder
import java.time.format.DateTimeParseException
import java.time.format.ResolverStyle
import java.time.temporal.ChronoField
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Why a request to the Trainy backend failed, in terms a screen can act on. */
data class APIError(
    val kind: Kind,
    override val message: String,
) : Exception(message) {
    enum class Kind {
        badRequest, unauthorized, notFound, rateLimited, upstreamUnavailable, server, offline, decoding,

        /** The train is known but does not leave on the date asked for. */
        notRunning,
    }
}

/** Swift's `(data: Data, status: Int)` answer of a transport. */
class TransportResponse(val data: ByteArray, val status: Int) {
    operator fun component1() = data
    operator fun component2() = status
}

/** Sends one HTTP request. Tests swap this for a canned-answer version. */
interface HTTPTransport {
    /** [timeout] is in seconds (Swift's `URLRequest.timeoutInterval`). */
    suspend fun send(request: Request, timeout: TimeInterval): TransportResponse
}

/**
 * Swift's `URLSessionTransport`, on OkHttp. Cancelling the coroutine cancels
 * the request too, so a search or board that is no longer wanted stops using
 * the connection. The call runs on OkHttp's own threads, never the caller's.
 */
class OkHttpTransport(private val client: OkHttpClient = sharedClient) : HTTPTransport {
    override suspend fun send(request: Request, timeout: TimeInterval): TransportResponse {
        val millis = (timeout * 1000).toLong()
        val call = client.newBuilder()
            .connectTimeout(millis, TimeUnit.MILLISECONDS)
            .readTimeout(millis, TimeUnit.MILLISECONDS)
            .writeTimeout(millis, TimeUnit.MILLISECONDS)
            .build()
            .newCall(request)
        return suspendCancellableCoroutine { continuation ->
            continuation.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    // A cancelled request is not a network problem, so not "offline".
                    if (call.isCanceled()) {
                        continuation.cancel(CancellationException("Request cancelled"))
                    } else {
                        continuation.resumeWithException(e)
                    }
                }

                override fun onResponse(call: Call, response: Response) {
                    val result = try {
                        response.use { TransportResponse(it.body?.bytes() ?: ByteArray(0), it.code) }
                    } catch (e: IOException) {
                        continuation.resumeWithException(e)
                        return
                    }
                    continuation.resume(result)
                }
            })
        }
    }

    companion object {
        val sharedClient: OkHttpClient by lazy { OkHttpClient() }
    }
}

/** Client for the Trainy backend. One method per endpoint of the contract. */
class TrainyAPI(
    val baseURL: URI,
    private val transport: HTTPTransport = OkHttpTransport(),
    private val timeout: TimeInterval = 12.0,
) {
    // MARK: Endpoints

    suspend fun health(): HealthDTO {
        val (data, status) = rawRequest("GET", "health")
        if (status !in 200 until 300) throw error(data, status)
        return decode(HealthDTO.serializer(), data)
    }

    /**
     * The run starting on `date`. With `from`, `date` is instead the day the
     * train leaves that station (a booking's boarding date), and the server
     * works out the run's start date from the timetable.
     */
    suspend fun train(number: String, date: String? = null, from: String? = null): TrainDTO =
        get("v1/trains/$number", mapOf("date" to date, "from" to if (date == null) null else from?.uppercase()))

    suspend fun pnr(pnr: String): PNRDTO =
        get("v1/pnr/${pnr.filter { it.isNumber }}")

    suspend fun board(station: String, arrivals: Boolean, hours: Int = 4): BoardDTO =
        get(
            "v1/stations/${station.uppercase()}/board",
            mapOf("type" to if (arrivals) "arrivals" else "departures", "hours" to hours.toString()),
        )

    suspend fun trainsBetween(from: String, to: String, date: String): List<BetweenDTO> =
        get("v1/trains/between", mapOf("from" to from.uppercase(), "to" to to.uppercase(), "date" to date))

    suspend fun punctuality(number: String): PunctualityDTO =
        get("v1/trains/$number/punctuality")

    suspend fun searchTrains(text: String): List<TrainRefDTO> =
        get("v1/trains/search", mapOf("q" to text))

    suspend fun searchStations(text: String): List<StationDTO> =
        get("v1/stations/search", mapOf("q" to text))

    // `stationStats(window:region:)` lives with its types in StationStats.kt,
    // as an extension built on `get`.

    suspend fun createShare(request: ShareRequest): CreatedShareDTO {
        val body = TrainyJson.encodeToString(ShareRequest.serializer(), request).toByteArray()
        val (data, status) = rawRequest("POST", "v1/shares", body = body)
        if (status !in 200 until 300) throw error(data, status)
        return unwrap(CreatedShareDTO.serializer(), data)
    }

    suspend fun share(code: String): ShareDTO =
        get("v1/shares/${code.uppercase()}")

    /** Replaces the name and trains of a share this phone created. */
    suspend fun updateShare(code: String, key: String, request: ShareRequest): ShareDTO {
        val body = TrainyJson.encodeToString(ShareRequest.serializer(), request).toByteArray()
        val (data, status) = rawRequest("PUT", "v1/shares/${code.uppercase()}", body = body, headers = mapOf(shareKeyHeader to key))
        if (status !in 200 until 300) throw error(data, status)
        return unwrap(ShareDTO.serializer(), data)
    }

    suspend fun deleteShare(code: String, key: String) {
        val (data, status) = rawRequest("DELETE", "v1/shares/${code.uppercase()}", headers = mapOf(shareKeyHeader to key))
        if (status !in 200 until 300) throw error(data, status)
    }

    /**
     * Tells `friend`'s share that the owner of `code` added it, so the
     * friend's phone adds them back. Repeating it is harmless.
     */
    suspend fun follow(code: String, key: String, friend: String) {
        val (data, status) = rawRequest("PUT", "v1/shares/${code.uppercase()}/follows/${friend.uppercase()}", headers = mapOf(shareKeyHeader to key))
        if (status !in 200 until 300) throw error(data, status)
    }

    /** Takes the owner of `code` off `friend`'s followers. */
    suspend fun unfollow(code: String, key: String, friend: String) {
        val (data, status) = rawRequest("DELETE", "v1/shares/${code.uppercase()}/follows/${friend.uppercase()}", headers = mapOf(shareKeyHeader to key))
        if (status !in 200 until 300) throw error(data, status)
    }

    /** Takes `follower` off this share's list, so no phone of this account adds them back. */
    suspend fun removeFollower(code: String, key: String, follower: String) {
        val (data, status) = rawRequest("DELETE", "v1/shares/${code.uppercase()}/followers/${follower.uppercase()}", headers = mapOf(shareKeyHeader to key))
        if (status !in 200 until 300) throw error(data, status)
    }

    /** The codes of everyone who added this phone's code, oldest first. */
    suspend fun followers(code: String, key: String): List<String> {
        val (data, status) = rawRequest("GET", "v1/shares/${code.uppercase()}/followers", headers = mapOf(shareKeyHeader to key))
        if (status !in 200 until 300) throw error(data, status)
        return unwrap(ShareFollowersDTO.serializer(), data).followers
    }

    // MARK: Plumbing

    /** A request with no body whose answer is decoded from the envelope. */
    internal suspend fun <T> send(method: String, path: String, answer: DeserializationStrategy<T>, token: String? = null): T {
        val (data, status) = rawRequest(method, path, headers = bearer(token))
        if (status !in 200 until 300) throw error(data, status)
        return unwrap(answer, data)
    }

    /** A request with a JSON body whose answer is decoded from the envelope. */
    internal suspend fun <T, Body> send(
        method: String, path: String, body: Body, bodySerializer: SerializationStrategy<Body>,
        answer: DeserializationStrategy<T>, token: String? = null,
    ): T {
        val bytes = TrainyJson.encodeToString(bodySerializer, body).toByteArray()
        val (data, status) = rawRequest(method, path, body = bytes, headers = bearer(token))
        if (status !in 200 until 300) throw error(data, status)
        return unwrap(answer, data)
    }

    /** A request answered with no content. */
    internal suspend fun sendEmpty(method: String, path: String, token: String? = null) {
        val (data, status) = rawRequest(method, path, headers = bearer(token))
        if (status !in 200 until 300) throw error(data, status)
    }

    /** A request with a JSON body answered with no content. */
    internal suspend fun <Body> sendEmpty(method: String, path: String, body: Body, bodySerializer: SerializationStrategy<Body>) {
        val bytes = TrainyJson.encodeToString(bodySerializer, body).toByteArray()
        val (data, status) = rawRequest(method, path, body = bytes)
        if (status !in 200 until 300) throw error(data, status)
    }

    /** A GET whose answer is decoded from the envelope. Query items that are null are left out. */
    internal suspend fun <T> get(path: String, query: Map<String, String?>, answer: DeserializationStrategy<T>): T {
        val (data, status) = rawRequest("GET", path, query = query)
        if (status !in 200 until 300) throw error(data, status)
        return unwrap(answer, data)
    }

    internal suspend inline fun <reified T> get(path: String, query: Map<String, String?> = emptyMap()): T =
        get(path, query, serializer<T>())

    fun request(
        method: String, path: String, query: Map<String, String?> = emptyMap(), body: ByteArray? = null, headers: Map<String, String> = emptyMap(),
    ): Request? {
        val base = baseURL.toString().toHttpUrlOrNull() ?: return null
        val url = base.newBuilder().addPathSegments(path)
        // Sorted, so the same request always has the same URL.
        for ((name, value) in query.entries.filter { it.value != null }.sortedBy { it.key }) {
            url.addQueryParameter(name, value)
        }
        val builder = Request.Builder().url(url.build()).header("Accept", "application/json")
        val requestBody = body?.toRequestBody(jsonMediaType)
        if (requestBody != null) builder.header("Content-Type", "application/json")
        builder.method(method, requestBody ?: if (method in bodyMethods) ByteArray(0).toRequestBody(null) else null)
        for ((name, value) in headers) builder.header(name, value)
        return builder.build()
    }

    /** For requests defined in other files of this module. */
    internal suspend fun rawRequest(
        method: String, path: String, query: Map<String, String?> = emptyMap(), body: ByteArray? = null, headers: Map<String, String> = emptyMap(),
    ): TransportResponse {
        val request = request(method, path, query, body, headers)
            ?: throw APIError(APIError.Kind.badRequest, tr("The server address is not valid."))
        try {
            return transport.send(request, timeout)
        } catch (e: CancellationException) {
            // The coroutine that asked was cancelled: not a network problem, so not "offline".
            throw e
        } catch (e: Exception) {
            throw APIError(APIError.Kind.offline, tr("Could not reach the Trainy server."))
        }
    }

    // MARK: Decoding

    @Serializable
    private class ErrorEnvelope(val error: Body) {
        @Serializable
        class Body(val code: String, val message: String)
    }

    companion object {
        const val shareKeyHeader = "X-Share-Key"

        private val jsonMediaType = "application/json".toMediaType()

        /** OkHttp insists these methods carry a body, even an empty one. */
        private val bodyMethods = setOf("POST", "PUT", "PATCH")

        /** Swift's `TrainyAPI.decoder`; dates go through [InstantSerializer]. */
        val decoder get() = TrainyJson

        private fun bearer(token: String?): Map<String, String> =
            token?.let { mapOf("Authorization" to "Bearer $it") } ?: emptyMap()

        private val internetDateTime: DateTimeFormatter = DateTimeFormatterBuilder()
            .appendPattern("uuuu-MM-dd'T'HH:mm:ss")
            .appendOffset("+HH:MM", "Z")
            .toFormatter()
            .withResolverStyle(ResolverStyle.STRICT)

        private val fractionalInternetDateTime: DateTimeFormatter = DateTimeFormatterBuilder()
            .appendPattern("uuuu-MM-dd'T'HH:mm:ss")
            .appendFraction(ChronoField.NANO_OF_SECOND, 1, 9, true)
            .appendOffset("+HH:MM", "Z")
            .toFormatter()
            .withResolverStyle(ResolverStyle.STRICT)

        /** Accepts ISO 8601 with an offset, with or without fractional seconds. */
        fun parseDate(text: String): Instant? {
            for (formatter in listOf(internetDateTime, fractionalInternetDateTime)) {
                try {
                    return OffsetDateTime.parse(text, formatter).toInstant()
                } catch (_: DateTimeParseException) {
                }
            }
            return null
        }

        fun <T> decode(type: DeserializationStrategy<T>, from: ByteArray): T {
            try {
                return TrainyJson.decodeFromString(type, from.decodeToString())
            } catch (e: Exception) {
                throw APIError(APIError.Kind.decoding, tr("The server sent something the app could not read."))
            }
        }

        /** Reads the payload out of the `{ "data": ... }` envelope; a bare payload is accepted too. */
        fun <T> unwrap(type: DeserializationStrategy<T>, from: ByteArray): T {
            try {
                val element = TrainyJson.parseToJsonElement(from.decodeToString())
                val payload = (element as? JsonObject)?.get("data")
                if (payload != null) return TrainyJson.decodeFromJsonElement(type, payload)
            } catch (_: Exception) {
            }
            return decode(type, from)
        }

        fun error(from: ByteArray, status: Int): APIError {
            val body = try {
                TrainyJson.decodeFromString(ErrorEnvelope.serializer(), from.decodeToString())
            } catch (_: Exception) {
                null
            }
            val code = body?.error?.code
            val kind = when {
                code == "bad_request" || (code == null && status == 400) -> APIError.Kind.badRequest
                code == "unauthorized" || (code == null && status == 401) -> APIError.Kind.unauthorized
                code == "not_found" || (code == null && status == 404) -> APIError.Kind.notFound
                code == "not_running" -> APIError.Kind.notRunning
                code == "rate_limited" || (code == null && status == 429) -> APIError.Kind.rateLimited
                code == "upstream_unavailable" || (code == null && status in setOf(502, 503, 504)) -> APIError.Kind.upstreamUnavailable
                else -> APIError.Kind.server
            }
            return APIError(kind, body?.error?.message ?: tr("The server answered with an error (%lld).", status))
        }
    }
}
