package app.trainy.core

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonTransformingSerializer
import java.time.Instant

/**
 * The one JSON configuration for everything the backend sends and receives.
 *
 * - `ignoreUnknownKeys`: Swift's `Decodable` skips keys it doesn't know.
 * - `explicitNulls = false`: a missing key decodes to `null` for an optional
 *   property, and `null`s are left out when encoding, as Swift's synthesized
 *   `Codable` does (`decodeIfPresent` / `encodeIfPresent`). Types whose Swift
 *   `encode(to:)` writes `null` on purpose use [NullsKeptSerializer].
 * - `encodeDefaults = true`: Swift encodes every stored property, including
 *   ones equal to their default (`DevicePrefs.journey = false`).
 * - `coerceInputValues`: a `null` for a property with a default gets the default.
 */
val TrainyJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
    encodeDefaults = true
}

/**
 * Dates as the backend writes them: ISO 8601 with an offset, with or without
 * fractional seconds (`TrainyAPI.parseDate`). Encoded as ISO 8601 in UTC.
 * Files with `Instant` properties say `@file:UseSerializers(InstantSerializer::class)`.
 */
object InstantSerializer : KSerializer<Instant> {
    override val descriptor: SerialDescriptor = PrimitiveSerialDescriptor("app.trainy.core.Instant", PrimitiveKind.STRING)

    override fun serialize(encoder: Encoder, value: Instant) = encoder.encodeString(value.toString())

    override fun deserialize(decoder: Decoder): Instant {
        val text = decoder.decodeString()
        return TrainyAPI.parseDate(text) ?: throw SerializationException("Not an ISO 8601 date: $text")
    }
}

/**
 * Writes `"key": null` for each of [keys] that is null, where Swift's custom
 * `encode(to:)` uses `encode` rather than `encodeIfPresent` because the
 * server wants the key there. Key order follows the class's properties.
 */
open class NullsKeptSerializer<T>(base: KSerializer<T>, private val keys: Set<String>) :
    JsonTransformingSerializer<T>(base) {
    override fun transformSerialize(element: JsonElement): JsonElement {
        val obj = element as? JsonObject ?: return element
        val out = LinkedHashMap<String, JsonElement>()
        for (index in 0 until descriptor.elementsCount) {
            val name = descriptor.getElementName(index)
            val value = obj[name]
            if (value != null) out[name] = value else if (name in keys) out[name] = JsonNull
        }
        for ((name, value) in obj) if (name !in out) out[name] = value
        return JsonObject(out)
    }
}
