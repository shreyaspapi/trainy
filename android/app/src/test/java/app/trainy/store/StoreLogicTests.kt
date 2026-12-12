package app.trainy.store

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Base64

class AppleIdentityTokenTests {
    private fun token(payload: String, padded: Boolean = false): String {
        val encoder = if (padded) Base64.getUrlEncoder() else Base64.getUrlEncoder().withoutPadding()
        val header = encoder.encodeToString("""{"alg":"RS256","kid":"x"}""".toByteArray())
        return "$header.${encoder.encodeToString(payload.toByteArray())}.signature"
    }

    @Test
    fun readsTheSubject() {
        val jwt = token("""{"iss":"https://appleid.apple.com","aud":"in.co.trainy.web","sub":"001234.abcdef0123456789.0042","email_verified":true}""")
        assertEquals("001234.abcdef0123456789.0042", AppleIdentityToken.subject(jwt))
    }

    @Test
    fun acceptsPaddingAndUrlSafeCharacters() {
        // A payload whose base64 has '-' / '_' and needs padding.
        val jwt = token("""{"sub":"a?>b","x":"~~~"}""", padded = true)
        assertEquals("a?>b", AppleIdentityToken.subject(jwt))
    }

    @Test
    fun noSubjectIsNull() {
        assertNull(AppleIdentityToken.subject(token("""{"iss":"https://appleid.apple.com"}""")))
        assertNull(AppleIdentityToken.subject(token("""{"sub":""}""")))
    }

    @Test
    fun malformedTokensAreNull() {
        assertNull(AppleIdentityToken.subject(""))
        assertNull(AppleIdentityToken.subject("only-one-part"))
        assertNull(AppleIdentityToken.subject("a.%%%not-base64%%%.c"))
        assertNull(AppleIdentityToken.subject("a.${Base64.getUrlEncoder().encodeToString("not json".toByteArray())}.c"))
    }
}

class DataExportTests {
    @Test
    fun sortsKeysAllTheWayDown() {
        val json = Json.parseToJsonElement("""{"b":1,"a":{"z":[{"y":1,"x":2}],"c":null}}""")
        val sorted = DataExport.sortedKeys(json).jsonObject
        assertEquals(listOf("a", "b"), sorted.keys.toList())
        val inner = sorted["a"]!!.jsonObject
        assertEquals(listOf("c", "z"), inner.keys.toList())
        assertEquals(listOf("x", "y"), (inner["z"]!!.jsonArray[0] as JsonObject).keys.toList())
    }
}
