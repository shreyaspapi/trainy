import Foundation

/// Where a tab's panel sits over the shared map.
///
/// On an iPhone held upright (and in a narrow iPad Split View) it is a sheet
/// at the bottom. On a wide screen (iPad, the open iPhone foldable, an iPhone
/// on its side) it is a floating column on the leading side with the map
/// filling the rest.
public enum PanelGeometry {
    /// Wide enough for the side column whatever the size class says. This is
    /// what put an iPhone on its side into the side layout before iPad support.
    public static let alwaysSideWidth: Double = 700
    /// A regular-width window (iPad) gets the side column from this width.
    /// Narrower than this there is too little map left beside it.
    public static let regularSideWidth: Double = 600

    /// The width of the side column for a window `width` points wide, or nil
    /// when the panel should be a bottom sheet.
    public static func sideWidth(windowWidth width: Double, regularWidth: Bool) -> Double? {
        guard width >= alwaysSideWidth || (regularWidth && width >= regularSideWidth) else { return nil }
        // Large iPads have room for a slightly wider column.
        return width >= 1000 ? 400 : 380
    }
}
