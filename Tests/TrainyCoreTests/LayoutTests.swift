import Testing
@testable import TrainyCore

@Suite struct LayoutTests {
    @Test func uprightIPhonesUseTheBottomSheet() {
        // iPhone SE, 16, 16 Pro Max held upright: compact width.
        for width in [320.0, 375, 393, 440] {
            #expect(PanelGeometry.sideWidth(windowWidth: width, regularWidth: false) == nil)
        }
        // A Pro Max is regular width on its side but upright it is not.
        #expect(PanelGeometry.sideWidth(windowWidth: 440, regularWidth: true) == nil)
    }

    @Test func iPhonesOnTheirSideKeepTheSideColumnTheyHadBefore() {
        // iPhone SE on its side stays a bottom sheet, as before.
        #expect(PanelGeometry.sideWidth(windowWidth: 667, regularWidth: false) == nil)
        // 16 and 16 Pro Max on their side (safe area removed): 380, as before.
        #expect(PanelGeometry.sideWidth(windowWidth: 734, regularWidth: false) == 380)
        #expect(PanelGeometry.sideWidth(windowWidth: 814, regularWidth: true) == 380)
    }

    @Test func iPadsInRegularWidthUseTheSideColumn() {
        // iPad mini and 11-inch upright, half of a 13-inch on its side.
        #expect(PanelGeometry.sideWidth(windowWidth: 744, regularWidth: true) == 380)
        #expect(PanelGeometry.sideWidth(windowWidth: 834, regularWidth: true) == 380)
        #expect(PanelGeometry.sideWidth(windowWidth: 678, regularWidth: true) == 380)
        // 13-inch upright and any large iPad on its side get the wider column.
        #expect(PanelGeometry.sideWidth(windowWidth: 1032, regularWidth: true) == 400)
        #expect(PanelGeometry.sideWidth(windowWidth: 1376, regularWidth: true) == 400)
    }

    @Test func narrowIPadSplitViewUsesTheBottomSheet() {
        // Slide Over and the narrow side of Split View are compact width.
        #expect(PanelGeometry.sideWidth(windowWidth: 320, regularWidth: false) == nil)
        #expect(PanelGeometry.sideWidth(windowWidth: 507, regularWidth: false) == nil)
        #expect(PanelGeometry.sideWidth(windowWidth: 639, regularWidth: false) == nil)
        // Regular width but too narrow for a column and a useful map.
        #expect(PanelGeometry.sideWidth(windowWidth: 560, regularWidth: true) == nil)
    }
}
