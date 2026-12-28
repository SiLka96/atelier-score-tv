package com.atelier.score

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Handler
import android.os.Looper
import android.service.dreams.DreamService
import android.view.View
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

/**
 * Quiet-luxury Atelier Score screensaver (DreamService) featuring a Swiss chronometer
 * dial, tabular digital clock, and subtle 60-second OLED pixel-shift protection.
 */
class AtelierClockDreamService : DreamService() {

    private lateinit var clockView: AtelierChronometerView

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        isInteractive = false
        isFullscreen = true
        isScreenBright = false

        clockView = AtelierChronometerView(this)
        setContentView(clockView)
    }

    override fun onDreamingStarted() {
        super.onDreamingStarted()
        clockView.start()
    }

    override fun onDreamingStopped() {
        clockView.stop()
        super.onDreamingStopped()
    }

    private class AtelierChronometerView(context: Context) : View(context) {
        private val handler = Handler(Looper.getMainLooper())
        private val timeFormat = SimpleDateFormat("HH:mm", Locale.US)
        private val dateFormat = SimpleDateFormat("EEEE · MMMM d", Locale.US)

        private var shiftX = 0f
        private var shiftY = 0f
        private var lastShiftMinute = -1

        private val bezelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#D4B483") // Brushed Champagne
            style = Paint.Style.STROKE
            strokeWidth = 6f
        }
        private val facePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#242320") // Warm Charcoal Face
            style = Paint.Style.FILL
        }
        private val tickPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#FAF8F5") // Ivory
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
        }
        private val secondPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#C86D51") // Terracotta
            style = Paint.Style.STROKE
            strokeWidth = 3f
            strokeCap = Paint.Cap.ROUND
        }
        private val handPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#FAF8F5")
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
        }
        private val capPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#D4B483")
            style = Paint.Style.FILL
        }
        private val timePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#EAE7E1") // Alabaster
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
            fontFeatureSettings = "tnum"
        }
        private val metaPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#D4B483")
            textAlign = Paint.Align.CENTER
            letterSpacing = 0.24f
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
        }

        private val ticker = object : Runnable {
            override fun run() {
                val cal = Calendar.getInstance()
                val minute = cal.get(Calendar.MINUTE)
                if (minute != lastShiftMinute) {
                    lastShiftMinute = minute
                    shiftX = Random.nextInt(-24, 25).toFloat()
                    shiftY = Random.nextInt(-18, 19).toFloat()
                }
                invalidate()
                handler.postDelayed(this, 1000L)
            }
        }

        fun start() {
            handler.removeCallbacks(ticker)
            handler.post(ticker)
        }

        fun stop() {
            handler.removeCallbacks(ticker)
        }

        override fun onDraw(canvas: Canvas) {
            canvas.drawColor(Color.parseColor("#1C1B19")) // Warm Charcoal OLED-safe base

            val cal = Calendar.getInstance()
            val sec = cal.get(Calendar.SECOND)
            val min = cal.get(Calendar.MINUTE)
            val hr = cal.get(Calendar.HOUR)

            val cx = width * 0.5f + shiftX
            val cy = height * 0.42f + shiftY
            val radius = min(width, height) * 0.22f

            // Chronometer dial
            canvas.drawCircle(cx, cy, radius, facePaint)
            canvas.drawCircle(cx, cy, radius, bezelPaint)

            for (i in 0 until 60) {
                val angle = Math.toRadians(i * 6.0 - 90.0)
                val isMajor = i % 5 == 0
                val inner = if (isMajor) radius * 0.80f else radius * 0.88f
                val outer = radius * 0.93f
                tickPaint.strokeWidth = if (isMajor) 4f else 1.5f
                tickPaint.alpha = if (isMajor) 235 else 110
                canvas.drawLine(
                    cx + (cos(angle) * inner).toFloat(),
                    cy + (sin(angle) * inner).toFloat(),
                    cx + (cos(angle) * outer).toFloat(),
                    cy + (sin(angle) * outer).toFloat(),
                    tickPaint
                )
            }

            // Hour hand
            val hrAngle = Math.toRadians((hr + min / 60.0) * 30.0 - 90.0)
            handPaint.strokeWidth = radius * 0.045f
            canvas.drawLine(
                cx, cy,
                cx + (cos(hrAngle) * radius * 0.48f).toFloat(),
                cy + (sin(hrAngle) * radius * 0.48f).toFloat(),
                handPaint
            )

            // Minute hand
            val minAngle = Math.toRadians((min + sec / 60.0) * 6.0 - 90.0)
            handPaint.strokeWidth = radius * 0.028f
            canvas.drawLine(
                cx, cy,
                cx + (cos(minAngle) * radius * 0.70f).toFloat(),
                cy + (sin(minAngle) * radius * 0.70f).toFloat(),
                handPaint
            )

            // Terracotta second sweep
            val secAngle = Math.toRadians(sec * 6.0 - 90.0)
            canvas.drawLine(
                cx - (cos(secAngle) * radius * 0.16f).toFloat(),
                cy - (sin(secAngle) * radius * 0.16f).toFloat(),
                cx + (cos(secAngle) * radius * 0.78f).toFloat(),
                cy + (sin(secAngle) * radius * 0.78f).toFloat(),
                secondPaint
            )

            canvas.drawCircle(cx, cy, radius * 0.055f, capPaint)

            // Tabular digital readout + brand wordmark
            timePaint.textSize = min(width, height) * 0.10f
            canvas.drawText(timeFormat.format(cal.time), cx, cy + radius * 1.55f, timePaint)

            metaPaint.textSize = min(width, height) * 0.024f
            canvas.drawText(
                "ATELIER · SCORE   ·   ${dateFormat.format(cal.time).uppercase(Locale.US)}",
                cx,
                cy + radius * 1.80f,
                metaPaint
            )
        }
    }
}
