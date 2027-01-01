package app.trainy.core

import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals

class L10nTests {
    @AfterTest fun reset() { L10n.lookup = { null } }

    @Test fun englishWithoutLookup() {
        assertEquals("Add to My Trains", tr("Add to My Trains"))
        assertEquals("Arrives in 5 min", tr("Arrives in %@", "5 min"))
        assertEquals("16 coaches", tr("%lld coaches", 16))
        assertEquals("2.5 km", tr("%.1f km", 2.5))
        assertEquals("100%", tr("100%%"))
    }

    @Test fun translationsCanReorder() {
        L10n.lookup = { if (it == "%@ to %@") "%2\$@ से पहले %1\$@" else null }
        assertEquals("KCG से पहले YPR", tr("%@ to %@", "YPR", "KCG"))
    }

    @Test fun missingArgumentsStayVisible() {
        assertEquals("Platform null", tr("Platform %@"))
    }
}
