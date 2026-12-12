package app.trainy.ui.components

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.vector.PathParser
import app.trainy.core.Coordinate

/**
 * India (and Sri Lanka) in outline, drawn from the Figma welcome screen's own
 * paths ("24 Welcome – Sign In", "Hero Map"); port of `WelcomeMapData.swift`.
 * Coordinates are SVG path data in a 195 x 221 canvas; scale them to fit
 * with [fit]. Shared by the welcome map and the Passport's violet map.
 */
object IndiaOutline {
    val size = Size(195f, 221f)

    /** The mainland outline. */
    val india: String = """
        M 8.8 95.2 C 5.8 96.5 4.8 97.7 5.6 98.9 C 6.5 100 7.3 101.6 8.1 103.6 C 8.9 105.6 10.1 107.6 11.6 109.3 C 13
        111.1 14.6 112.8 16.3 114.4 C 18 116 19.5 116.8 21 116.8 C 22.5 116.8 24.2 116.2 26.1 115.1 C 27.9 114 29.1
        112.4 29.5 110.4 C 29.9 108.3 30.5 107.9 31.4 109 C 32.2 110.1 32.7 112.1 32.8 114.8 C 32.9 117.5 33 120.5
        33.1 123.9 C 33.2 127.3 33.7 130.9 34.5 134.7 C 35.4 138.5 36.3 142.4 37.4 146.2 C 38.4 150 39.7 153.8 41.1
        157.4 C 42.6 161 43.9 164.2 44.9 167.2 C 46 170.1 47.3 173.1 49 176.3 C 50.7 179.4 52.1 182.7 53.4 186.1 C
        54.6 189.5 55.9 192.6 57.1 195.5 C 58.4 198.5 59.6 200.4 60.9 201.4 C 62.2 202.3 63.5 202.1 64.9 200.7 C 66.2
        199.3 67.9 198 69.9 196.8 C 71.9 195.5 73.6 193.7 75.1 191.3 C 76.5 189 77.3 186 77.4 182.4 C 77.5 178.7 78.1
        175.5 79 172.6 C 79.9 169.6 80.2 166.4 79.8 162.8 C 79.4 159.2 80 156.2 81.7 154 C 83.4 151.7 85.6 149.5 88.6
        147.2 C 91.5 145 94.2 142.7 96.5 140.5 C 98.8 138.2 101.5 135.5 104.6 132.3 C 107.8 129.2 111 126.7 114.4
        124.9 C 117.7 123.1 119.9 120.7 121 117.8 C 122 114.9 123.7 113 126 112.1 C 128.3 111.1 130.4 110.5 132.3 110
        C 134.2 109.6 135 107.9 134.8 105 C 134.6 102 134.2 99.2 133.5 96.5 C 132.9 93.8 132.1 91.4 131 89.4 C 130
        87.4 129.9 85.3 130.7 83 C 131.5 80.7 133.3 79.9 136 80.6 C 138.8 81.3 140.2 82.4 140.5 84 C 140.7 85.6 143.3
        86.7 148.3 87.4 C 153.4 88.1 154.7 89.5 152.4 91.8 C 150.1 94 149 96.3 149.2 98.5 C 149.5 100.8 150.6 101.7
        152.7 101.3 C 154.8 100.8 156.2 101.9 156.8 104.6 C 157.4 107.3 158.5 107.6 160 105.3 C 161.4 103 162.3 100.7
        162.4 98.2 C 162.7 95.7 164.1 92.9 166.9 89.8 C 169.6 86.6 171.5 83.7 172.5 81 C 173.5 78.3 176.1 75.8 180
        73.5 C 184 71.3 186.4 69.5 187 68.1 C 187.6 66.8 186.7 64.9 184.1 62.4 C 181.6 59.9 178.7 58.8 175.4 59 C 172
        59.2 167.7 61 162.4 64.4 C 157.2 67.8 154.5 70.5 154.3 72.5 C 154.1 74.5 151.7 75.7 147 75.9 C 142.4 76.1
        139.2 75.7 137.3 74.6 C 135.4 73.4 134.4 72.1 134.2 70.5 C 133.9 68.9 133.1 68.2 131.6 68.4 C 130.2 68.7 129.5
        70.3 129.5 73.5 C 129.5 76.7 128.3 78.4 126 78.6 C 123.7 78.8 121.3 78.7 118.8 78.3 C 116.2 77.8 113.2 76.6
        109.7 74.6 C 106.1 72.5 103.5 71.6 101.8 71.8 C 100.1 72 96.8 71 92 68.8 C 87.2 66.5 83.9 65 82 64.1 C 80.1
        63.2 79.5 61.1 80.1 58 C 80.7 54.8 81.7 53.1 82.9 52.9 C 84.2 52.7 83.7 51.8 81.4 50.2 C 79.1 48.6 76.9 47.4
        74.7 46.5 C 72.7 45.6 71.4 43.9 71 41.4 C 70.5 38.9 71.2 37.1 72.9 36 C 74.6 34.9 76 32.6 77.3 29.2 C 78.5
        25.9 79.4 23.1 79.8 20.8 C 80.2 18.5 78 17.3 73.2 17.1 C 68.4 16.9 64.7 15.5 62.2 13 C 59.7 10.5 56.1 9 51.5
        8.3 C 46.9 7.6 42.7 8.2 38.9 10 C 35.2 11.8 33.7 14 34.5 16.8 C 35.4 19.5 36.3 21.9 37.4 24.2 C 38.4 26.4 39.2
        28.5 39.8 30.3 C 40.5 32.1 41.6 33.6 43 35 C 44.5 36.4 45 38 44.6 40 C 44.2 42.1 43.3 44.9 42.1 48.5 C 40.8
        52.1 39.1 55.2 37 57.7 C 34.9 60.1 32.8 62.6 30.7 65.1 C 28.7 67.5 26.2 68.8 23.2 68.8 C 20.3 68.8 17.7 70
        15.7 72.5 C 13.6 75 13.3 77.5 14.7 79.9 C 16.2 82.4 17.6 85.1 19.1 88.1 C 20.6 91 20 92.6 17.2 92.8 C 14.5 93
        11.7 93.8 8.8 95.2 Z
    """.trimIndent().replace('\n', ' ')

    /** Sri Lanka. */
    val lanka: String = """
        M 77.9 195.5 C 77.9 193 78.9 192.3 80.7 193.2 C 82.6 194.1 84.1 195.4 85.1 197.2 C 86.2 199 87.3 201.3 88.6
        204 C 89.9 206.7 90.2 209.1 89.5 211.1 C 88.9 213.1 87.6 214.6 85.5 215.7 C 83.4 216.7 81.7 216.7 80.4 215.7 C
        79.1 214.6 78.3 212.8 77.9 210.1 C 77.5 207.4 77.4 204.9 77.6 202.7 C 77.8 200.4 77.9 198 77.9 195.5 Z
    """.trimIndent().replace('\n', ' ')

    /** Mumbai (start) to Delhi (end). */
    val route: String = """
        M 33.4 129.2 C 33.6 128 33.6 125.2 33.6 120.7 C 33.6 116.2 33.9 112.8 34.6 110.3 C 35.3 107.8 36.1 106.1 37
        105 C 37.9 103.9 39 103.3 40.4 103.2 C 41.7 103.1 43.2 102.5 44.8 101.3 C 46.5 100.2 47.7 99.6 48.6 99.2 C
        49.3 98.9 50.2 96.9 51.1 93 C 52 89.1 53 86.2 54 84.4 C 55.1 82.5 56.8 80.2 59.1 77.5 C 61.5 74.7 62.9 73.1
        63.3 72.5 C 63.7 71.9 62.9 69 61 63.8
    """.trimIndent().replace('\n', ' ')

    /** Soft lighter patches: Thar, central India, the northeast, the Western Ghats. */
    val tones: List<Rect> = listOf(
        Rect(Offset(10f, 60f), Size(27.7f, 27f)),
        Rect(Offset(56.6f, 99.2f), Size(50.3f, 32.5f)),
        Rect(Offset(147.1f, 68.1f), Size(32.6f, 27f)),
        Rect(Offset(48.4f, 127.6f), Size(10f, 56.8f)),
    )

    val delhiLabel = Rect(Offset(65.6f, 58.6f), Size(20f, 11f))
    val mumbaiLabel = Rect(Offset(37.9f, 124f), Size(31f, 11f))
    val marker = Rect(Offset(25.9f, 89f), Size(28.6f, 28.6f))

    /** The outlines as Compose paths, in canvas units. */
    val indiaPath: Path by lazy { parse(india) }
    val lankaPath: Path by lazy { parse(lanka) }
    val routePath: Path by lazy { parse(route) }

    private fun parse(data: String): Path = PathParser().parsePathString(data).toPath()

    /**
     * Where a coordinate falls on the outline, in canvas units. The Figma
     * drawing is a plain (equirectangular) picture, so a linear fit is used,
     * pinned on Mumbai and Delhi (the ends of [route]) and checked against
     * Kanyakumari, Kolkata and Chennai; it is within a couple of units.
     */
    fun project(coordinate: Coordinate): Offset = Offset(
        x = (33.4 + (coordinate.longitude - 72.88) * 6.39).toFloat(),
        y = (129.2 - (coordinate.latitude - 19.07) * 6.7).toFloat(),
    )

    /** Scale and offset that fit the canvas, centred, into [target]. */
    data class Fit(val scale: Float, val offset: Offset) {
        fun apply(point: Offset) = Offset(offset.x + point.x * scale, offset.y + point.y * scale)
    }

    fun fit(target: Size): Fit {
        val s = minOf(target.width / size.width, target.height / size.height)
        return Fit(s, Offset((target.width - size.width * s) / 2, (target.height - size.height * s) / 2))
    }
}
