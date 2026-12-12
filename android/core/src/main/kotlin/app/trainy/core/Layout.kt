package app.trainy.core

/**
 * Where a tab's panel sits over the shared map.
 *
 * On an iPhone held upright (and in a narrow iPad Split View) it is a sheet
 * at the bottom. On a wide screen (iPad, the open iPhone foldable, an iPhone
 * on its side) it is a floating column on the leading side with the map
 * filling the rest. Widths are in points (dp on Android).
 */
object PanelGeometry {
    /**
     * Wide enough for the side column whatever the size class says. This is
     * what put an iPhone on its side into the side layout before iPad support.
     */
    const val alwaysSideWidth: Double = 700.0

    /**
     * A regular-width window (iPad) gets the side column from this width.
     * Narrower than this there is too little map left beside it.
     */
    const val regularSideWidth: Double = 600.0

    /**
     * The width of the side column for a window `width` points wide, or null
     * when the panel should be a bottom sheet.
     */
    fun sideWidth(windowWidth: Double, regularWidth: Boolean): Double? {
        if (!(windowWidth >= alwaysSideWidth || (regularWidth && windowWidth >= regularSideWidth))) return null
        // Large iPads have room for a slightly wider column.
        return if (windowWidth >= 1000) 400.0 else 380.0
    }
}
