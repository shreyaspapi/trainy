@file:UseSerializers(InstantSerializer::class)

package app.trainy.core

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.UseSerializers
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.descriptors.buildClassSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonEncoder
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import java.time.Instant

// The JSON the Trainy backend returns (see backend/README.md for the contract).
// Fields the backend may not know are optional so one missing value never
// breaks a whole screen.

@Serializable
data class StationDTO(
    val code: String,
    val name: String,
)

@Serializable
data class TrainRefDTO(
    val number: String,
    val name: String,
)

@Serializable
data class StopDTO(
    val code: String,
    val name: String,
    val lat: Double?,
    val lon: Double?,
    val distanceKm: Double?,
    val day: Int?,
    val scheduledArrival: Instant?,
    val scheduledDeparture: Instant?,
    val expectedArrival: Instant?,
    val expectedDeparture: Instant?,
    val delayMinutes: Double?,
    val platform: String?,
    /** `departed`, `next` or `upcoming` */
    val status: String,
    /**
     * Stations between this stop and the next where the train does not
     * stop. Older servers leave it out; empty when the provider has none.
     */
    var passing: List<PassingDTO>? = null,
)

/** A station the train runs through without stopping. Times are estimates. */
@Serializable
data class PassingDTO(
    val code: String,
    val name: String,
    val lat: Double? = null,
    val lon: Double? = null,
    val distanceKm: Double? = null,
    val scheduledPass: Instant? = null,
    val expectedPass: Instant? = null,
    /** `passed`, `next` or `upcoming` */
    val status: String,
)

@Serializable
data class LiveDTO(
    /** `running`, `not_started`, `arrived` or `cancelled` */
    val status: String,
    val lat: Double?,
    val lon: Double?,
    val speedKmh: Double?,
    val delayMinutes: Double?,
    val lastStationCode: String?,
    val nextStationCode: String?,
    val description: String?,
    val updatedAt: Instant?,
)

@Serializable
data class TrainDTO(
    val number: String,
    val name: String,
    /** Journey start date, `yyyy-MM-dd` */
    val date: String,
    val from: StationDTO,
    val to: StationDTO,
    val distanceKm: Double?,
    val durationMinutes: Double?,
    val stops: List<StopDTO>,
    /** `[lon, lat]` pairs */
    val route: List<List<Double>>,
    val live: LiveDTO?,
    val formation: List<String>,
)

@Serializable
data class PassengerDTO(
    val index: Int,
    val bookingStatus: String,
    val currentStatus: String,
    val coach: String?,
    val berth: Int?,
    val berthType: String?,
    val confirmed: Boolean,
)

@Serializable
data class PNRDTO(
    val pnr: String,
    val trainNumber: String,
    val trainName: String,
    val date: String,
    val from: StationDTO,
    val to: StationDTO,
    val boarding: StationDTO?,
    val classCode: String?,
    val className: String?,
    val chartPrepared: Boolean,
    val fare: Double?,
    val passengers: List<PassengerDTO>,
    val confirmationChance: Double?,
)

@Serializable
data class BoardRowDTO(
    val trainNumber: String,
    val trainName: String,
    val scheduledTime: Instant,
    val expectedTime: Instant?,
    val delayMinutes: Double?,
    val platform: String?,
    val origin: StationDTO?,
    val destination: StationDTO?,
    /** `on_time`, `late`, `boarding`, `arrived`, `departed` or `cancelled` */
    val status: String,
)

@Serializable
data class BoardDTO(
    val station: StationDTO,
    val rows: List<BoardRowDTO>,
)

@Serializable
data class ClassDTO(
    val code: String,
    val status: String?,
    val fare: Double?,
)

@Serializable
data class BetweenDTO(
    val number: String,
    val name: String,
    /**
     * `yyyy-MM-dd` the run left its origin; earlier than `departure` for a
     * train that reaches the station on day 2 or later. Older servers omit it.
     */
    val startDate: String?,
    val departure: Instant,
    val arrival: Instant,
    val durationMinutes: Double?,
    val averageDelayMinutes: Double?,
    val classes: List<ClassDTO>,
)

@Serializable
data class PunctualityDTO(
    val averageDelayMinutes: Double?,
    val onTimePercent: Double?,
    val stations: List<Station>,
    val recentRuns: List<Run>,
    val disruptions: List<Disruption>,
) {
    @Serializable
    data class Station(
        val code: String,
        val name: String,
        val averageDelayMinutes: Double,
    )

    @Serializable
    data class Run(
        val date: String,
        val delayMinutes: Double,
    )

    @Serializable
    data class Disruption(
        val title: String,
        val detail: String,
    )
}

/** One train in a share: the run and the part of the route travelled. */
@Serializable
data class SharedTripDTO(
    val trainNumber: String,
    val date: String,
    val fromCode: String,
    val toCode: String,
)

/** A traveller's share: their name and every train they're taking. */
@Serializable
data class ShareDTO(
    val code: String,
    val name: String,
    val trips: List<SharedTripDTO>,
    /** The owner's Passport, when the server let this phone see it. */
    var passport: SharePassportDTO? = null,
)

/** The answer to creating a share. `key` is needed to change or delete it later. */
@Serializable
data class CreatedShareDTO(
    val code: String,
    val name: String,
    val trips: List<SharedTripDTO>,
    val key: String,
)

/** Who added a share's code; only its owner can ask. */
@Serializable
data class ShareFollowersDTO(
    val followers: List<String>,
)

@Serializable(with = ShareRequest.Serializer::class)
data class ShareRequest(
    val name: String,
    val trips: List<SharedTripDTO>,
    /** Left out, the server keeps the Passport it has. */
    var passport: SharePassportDTO? = null,
    /**
     * With no `passport`: true sends `"passport": null`, which removes the
     * one the server has (Passport Sharing set to Only me).
     */
    var removesPassport: Boolean = false,
) {
    /** Only `name`, `trips` and `passport` are keys; `removesPassport` decides `null` vs missing. */
    object Serializer : KSerializer<ShareRequest> {
        private val trips = ListSerializer(SharedTripDTO.serializer())

        override val descriptor: SerialDescriptor = buildClassSerialDescriptor("app.trainy.core.ShareRequest") {
            element("name", String.serializer().descriptor)
            element("trips", trips.descriptor)
            element("passport", SharePassportDTO.serializer().descriptor, isOptional = true)
        }

        override fun serialize(encoder: Encoder, value: ShareRequest) {
            val json = (encoder as JsonEncoder).json
            val out = LinkedHashMap<String, kotlinx.serialization.json.JsonElement>()
            out["name"] = json.encodeToJsonElement(String.serializer(), value.name)
            out["trips"] = json.encodeToJsonElement(trips, value.trips)
            val passport = value.passport
            if (passport != null) {
                out["passport"] = json.encodeToJsonElement(SharePassportDTO.serializer(), passport)
            } else if (value.removesPassport) {
                out["passport"] = JsonNull
            }
            encoder.encodeJsonElement(JsonObject(out))
        }

        override fun deserialize(decoder: Decoder): ShareRequest {
            val input = decoder as JsonDecoder
            val obj = input.decodeJsonElement().jsonObject
            val json = input.json
            val name = json.decodeFromJsonElement(String.serializer(), obj["name"] ?: JsonNull)
            val tripList = json.decodeFromJsonElement(trips, obj["trips"] ?: JsonNull)
            val raw = obj["passport"]
            val passport = if (raw == null || raw is JsonNull) null else json.decodeFromJsonElement(SharePassportDTO.serializer(), raw)
            // `"passport": null` is the removal; a missing key keeps it.
            return ShareRequest(name = name, trips = tripList, passport = passport, removesPassport = raw is JsonNull)
        }
    }
}

@Serializable
data class HealthDTO(
    val status: String,
    val provider: String,
    val budget: Budget?,
) {
    @Serializable
    data class Budget(
        val used: Int,
        val limit: Int,
    )
}

/** What the backend says about where an answer came from. */
@Serializable
data class ResponseMeta(
    val source: String?,
    val fetchedAt: Instant?,
    val cached: Boolean?,
    val stale: Boolean?,
)
