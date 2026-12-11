package app.trainy.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class LayoutTests {
    @Test
    fun uprightIPhonesUseTheBottomSheet() {
        // iPhone SE, 16, 16 Pro Max held upright: compact width.
        for (width in listOf(320.0, 375.0, 393.0, 440.0)) {
            assertNull(PanelGeometry.sideWidth(windowWidth = width, regularWidth = false))
        }
        // A Pro Max is regular width on its side but upright it is not.
        assertNull(PanelGeometry.sideWidth(windowWidth = 440.0, regularWidth = true))
    }

    @Test
    fun iPhonesOnTheirSideKeepTheSideColumnTheyHadBefore() {
        // iPhone SE on its side stays a bottom sheet, as before.
        assertNull(PanelGeometry.sideWidth(windowWidth = 667.0, regularWidth = false))
        // 16 and 16 Pro Max on their side (safe area removed): 380, as before.
        assertEquals(380.0, PanelGeometry.sideWidth(windowWidth = 734.0, regularWidth = false))
        assertEquals(380.0, PanelGeometry.sideWidth(windowWidth = 814.0, regularWidth = true))
    }

    @Test
    fun iPadsInRegularWidthUseTheSideColumn() {
        // iPad mini and 11-inch upright, half of a 13-inch on its side.
        assertEquals(380.0, PanelGeometry.sideWidth(windowWidth = 744.0, regularWidth = true))
        assertEquals(380.0, PanelGeometry.sideWidth(windowWidth = 834.0, regularWidth = true))
        assertEquals(380.0, PanelGeometry.sideWidth(windowWidth = 678.0, regularWidth = true))
        // 13-inch upright and any large iPad on its side get the wider column.
        assertEquals(400.0, PanelGeometry.sideWidth(windowWidth = 1032.0, regularWidth = true))
        assertEquals(400.0, PanelGeometry.sideWidth(windowWidth = 1376.0, regularWidth = true))
    }

    @Test
    fun narrowIPadSplitViewUsesTheBottomSheet() {
        // Slide Over and the narrow side of Split View are compact width.
        assertNull(PanelGeometry.sideWidth(windowWidth = 320.0, regularWidth = false))
        assertNull(PanelGeometry.sideWidth(windowWidth = 507.0, regularWidth = false))
        assertNull(PanelGeometry.sideWidth(windowWidth = 639.0, regularWidth = false))
        // Regular width but too narrow for a column and a useful map.
        assertNull(PanelGeometry.sideWidth(windowWidth = 560.0, regularWidth = true))
    }
}
