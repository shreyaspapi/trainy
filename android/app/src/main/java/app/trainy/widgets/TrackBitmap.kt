package app.trainy.widgets

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import androidx.core.content.ContextCompat
import app.trainy.R
import app.trainy.core.TrainyPalette
import kotlin.math.max
import kotlin.math.min

/**
 * `MMCT ●━━━[train]────● NDLS` drawn into a bitmap (iOS `WidgetRouteTrack`):
 * widgets can't place the train at a fraction of the width with layout alone.
 */
object TrackBitmap {
    /**
     * `widthDp` × `heightDp`, the codes `codeSp` big, the train at `progress`
     * (0…1); without `marker` a plain grey line (a train not left yet).
     */
    fun draw(
        context: Context, widthDp: Float, heightDp: Float, from: String, to: String,
        progress: Double, codeSp: Float, marker: Boolean,
    ): Bitmap {
        // Sharp enough, and small enough for a widget's bitmap budget.
        val d = min(context.resources.displayMetrics.density, 2.5f)
        val w = max(1, (widthDp * d).toInt())
        val h = max(1, (heightDp * d).toInt())
        val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val mid = h / 2f

        val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = 0xFFFFFFFF.toInt()
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            textSize = codeSp * d
        }
        // Codes shrink (to half) rather than squeeze the track out.
        val gap = codeSp * 0.3f * d
        val minTrack = 40 * d
        while (text.measureText(from) + text.measureText(to) + 2 * gap + minTrack > w && text.textSize > codeSp * d / 2) {
            text.textSize *= 0.92f
        }
        val baseline = mid - (text.descent() + text.ascent()) / 2
        val fromWidth = text.measureText(from)
        val toWidth = text.measureText(to)
        canvas.drawText(from, 0f, baseline, text)
        canvas.drawText(to, w - toWidth, baseline, text)

        val start = fromWidth + gap
        val end = w - toWidth - gap
        if (end <= start) return bitmap
        val width = end - start
        val clamped = min(1.0, max(0.0, progress)).toFloat()
        val dot = max(5 * d, codeSp * 0.17f * d)
        val x = start + dot / 2 + (width - dot) * clamped

        val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = TrainyPalette.track.toInt() }
        canvas.drawRoundRect(RectF(start, mid - 1.25f * d, end, mid + 1.25f * d), 2 * d, 2 * d, line)
        if (marker) {
            line.color = TrainyPalette.yellow.toInt()
            canvas.drawRoundRect(RectF(start, mid - 1.5f * d, x, mid + 1.5f * d), 2 * d, 2 * d, line)
        }
        line.color = if (marker) TrainyPalette.yellow.toInt() else 0x8CFFFFFF.toInt()
        canvas.drawCircle(start + dot / 2, mid, dot / 2, line)
        line.color = 0x8CFFFFFF.toInt()
        canvas.drawCircle(end - dot / 2, mid, dot / 2, line)
        if (marker) {
            val size = min(h.toFloat(), max(14 * d, codeSp * 0.7f * d))
            val left = min(max(start, x - size / 2), end - size)
            ContextCompat.getDrawable(context, R.drawable.ic_live_tracker)?.let {
                it.setBounds(left.toInt(), (mid - size / 2).toInt(), (left + size).toInt(), (mid + size / 2).toInt())
                it.draw(canvas)
            }
        }
        return bitmap
    }
}
