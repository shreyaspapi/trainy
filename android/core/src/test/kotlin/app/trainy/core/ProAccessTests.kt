package app.trainy.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class ProAccessTests {
    private val now = instantSince1970(1_800_000_000.0)
    private val trip = "12951-2026-12-12"

    private fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it.toInt() and 0xFF) }

    @Test
    fun sha256MatchesKnownDigests() {
        assertEquals("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", hex(SHA256Digest.hash(ByteArray(0))))
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", hex(SHA256Digest.hash("abc".toByteArray())))
        // More than one 64-byte block.
        assertEquals(
            "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3",
            hex(SHA256Digest.hash(ByteArray(1000) { 'a'.code.toByte() })),
        )
    }

    @Test
    fun journeyTokenIsStableAndMarkedAsCustomUUID() {
        // SHA-256("trainy-journey:12951-2026-12-12") starts 3208ed5a84854813 07a8701b7ecf9007.
        val token = JourneyPass.token(forTrip = trip)
        assertEquals("3208ED5A-8485-8813-87A8-701B7ECF9007", token.uuidString)
        assertEquals(token, JourneyPass.token(forTrip = trip))
        assertNotEquals(token, JourneyPass.token(forTrip = "12951-2026-12-13"))
    }

    @Test
    fun nothingBoughtUnlocksNothing() {
        val access = ProAccess(emptyList<PurchaseRecord>())
        assertFalse(access.isMember(at = now))
        assertFalse(access.hasPro(tripID = null, at = now))
        assertFalse(access.hasPro(tripID = trip, at = now))
    }

    @Test
    fun lifetimeUnlocksEverything() {
        val access = ProAccess(listOf(PurchaseRecord(productID = ProProduct.lifetime)))
        assertTrue(access.isMember(at = now))
        assertTrue(access.hasPro(tripID = null, at = now))
        assertTrue(access.hasPro(tripID = trip, at = now))
    }

    @Test
    fun seasonCountsOnlyUntilItEnds() {
        val access = ProAccess(
            listOf(
                PurchaseRecord(productID = ProProduct.season, expiration = now.addingTimeInterval(-400.0 * 86400)),
                PurchaseRecord(productID = ProProduct.season, expiration = now.addingTimeInterval(30.0 * 86400)),
            ),
        )
        assertEquals(now.addingTimeInterval(30.0 * 86400), access.seasonUntil)
        assertTrue(access.isMember(at = now))
        assertTrue(access.hasPro(tripID = null, at = now))
        assertFalse(access.isMember(at = now.addingTimeInterval(31.0 * 86400)))
    }

    @Test
    fun refundsAreIgnored() {
        val access = ProAccess(
            listOf(
                PurchaseRecord(productID = ProProduct.lifetime, revoked = true),
                PurchaseRecord(productID = ProProduct.season, expiration = now.addingTimeInterval(86400.0), revoked = true),
                PurchaseRecord(productID = ProProduct.journey, appAccountToken = JourneyPass.token(forTrip = trip), revoked = true),
            ),
        )
        assertFalse(access.isMember(at = now))
        assertFalse(access.hasPro(tripID = trip, at = now))
    }

    @Test
    fun journeyPassUnlocksOnlyItsTrip() {
        val access = ProAccess(
            listOf(
                PurchaseRecord(productID = ProProduct.journey, appAccountToken = JourneyPass.token(forTrip = trip)),
                PurchaseRecord(productID = ProProduct.journey, appAccountToken = null),
            ),
        )
        assertFalse(access.isMember(at = now))
        assertTrue(access.hasPro(tripID = trip, at = now))
        assertFalse(access.hasPro(tripID = "12952-2026-12-12", at = now))
        assertFalse(access.hasPro(tripID = null, at = now))
    }

    @Test
    fun playEntitlementsSurviveAFailedQuery() {
        val known = PlayEntitlements().updated(inApp = listOf(ProProduct.lifetime), subs = listOf(ProProduct.season), now = now)
        assertTrue(ProAccess(known.records()).isMember(at = now))
        // Offline: neither query answered, so nothing is taken away.
        val offline = known.updated(inApp = null, subs = null, now = now.addingTimeInterval(86400.0))
        assertEquals(known, offline)
        assertTrue(ProAccess(offline.records()).lifetime)
    }

    @Test
    fun playEntitlementsFollowWhatPlayLists() {
        val known = PlayEntitlements(lifetime = true, seasonSeenAt = now)
        // Play answered and lists neither: refunded or expired.
        val gone = known.updated(inApp = emptyList(), subs = emptyList(), now = now)
        assertEquals(PlayEntitlements(), gone)
        assertFalse(ProAccess(gone.records()).isMember(at = now))
        // Only the subscriptions query answered: Lifetime stays as it was.
        assertTrue(known.updated(inApp = null, subs = emptyList(), now = now).lifetime)
    }

    @Test
    fun seasonTicketLastsAWeekWithoutPlay() {
        val access = ProAccess(PlayEntitlements(seasonSeenAt = now).records())
        assertTrue(access.isMember(at = now.addingTimeInterval(6.0 * 86400)))
        assertFalse(access.isMember(at = now.addingTimeInterval(8.0 * 86400)))
    }

    @Test
    fun unknownProductsAreIgnored() {
        val access = ProAccess(listOf(PurchaseRecord(productID = "in.co.trainy.app.something", expiration = now.addingTimeInterval(86400.0))))
        assertEquals(ProAccess(), access)
    }
}
