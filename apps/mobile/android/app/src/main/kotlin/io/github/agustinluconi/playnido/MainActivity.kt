package io.github.agustinluconi.playnido

import android.app.PictureInPictureParams
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.util.Rational
import androidx.annotation.RequiresApi
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import com.ryanheise.audioservice.AudioServiceActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/** Lo que Flutter no trae: la ventana flotante y el aviso de que se sacaron los auriculares. */
class MainActivity : AudioServiceActivity() {
    private var channel: MethodChannel? = null

    private val canFloat: Boolean
        get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
    }

    override fun onPostResume() {
        super.onPostResume()
        clearBars()
    }

    /**
     * Las barras de Android, transparentes y con íconos que se lean. Se repite al volver porque
     * Flutter solo se lo dice a la primera pantalla, y en las otras pone los valores de fábrica.
     */
    @Suppress("DEPRECATION")
    private fun clearBars() {
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) window.isNavigationBarContrastEnforced = false
        val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = night != Configuration.UI_MODE_NIGHT_YES
            isAppearanceLightNavigationBars = night != Configuration.UI_MODE_NIGHT_YES
        }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        channel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "app/sistema").apply {
            setMethodCallHandler { call, result ->
                when (call.method) {
                    "preparar" -> {
                        floatOnLeave = call.argument<Boolean>("automatico") ?: false
                        ratio = ratioOf(call.argument<Int>("ancho") ?: 0, call.argument<Int>("alto") ?: 0)
                        prepareToFloat()
                        result.success(null)
                    }
                    "flotar" -> {
                        if (canFloat && !isFinishing) enterPictureInPictureMode(params())
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
        }
        Headphones.watch(applicationContext, flutterEngine)
    }

    /** Al volver a abrir la app la pantalla es otra, y Android no sabe lo que se le dijo a la anterior. */
    override fun onStart() {
        super.onStart()
        prepareToFloat()
    }

    /** Con la pantalla ya cerrada no hay nada que preparar, aunque la música siga. */
    private fun prepareToFloat() {
        if (canFloat && !isFinishing && !isDestroyed) setPictureInPictureParams(params())
    }

    /** Android solo acepta ventanas entre 1:2,39 y 2,39:1. */
    private fun ratioOf(width: Int, height: Int): Rational {
        if (width <= 0 || height <= 0) return Rational(16, 9)
        val value = width.toDouble() / height
        return when {
            value > 2.39 -> Rational(239, 100)
            value < 1 / 2.39 -> Rational(100, 239)
            else -> Rational(width, height)
        }
    }

    @RequiresApi(Build.VERSION_CODES.O)
    private fun params(): PictureInPictureParams = PictureInPictureParams.Builder().apply {
        setAspectRatio(ratio)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setAutoEnterEnabled(floatOnLeave)
    }.build()

    /** Desde Android 12 lo hace el sistema con setAutoEnterEnabled. */
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (floatOnLeave && canFloat && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            enterPictureInPictureMode(params())
        }
    }

    override fun onPictureInPictureModeChanged(floating: Boolean, newConfig: Configuration?) {
        super.onPictureInPictureModeChanged(floating, newConfig)
        channel?.invokeMethod("cambio", floating)
        // Al agrandarla la app vuelve a la vista; si no volvió, la cerraron.
        if (!floating && !lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) {
            channel?.invokeMethod("cerrada", null)
        }
    }

    /** Dura más que la pantalla, igual que la música. */
    private companion object {
        var floatOnLeave = false
        var ratio = Rational(16, 9)
    }
}

/** Vive con la app y no con la pantalla, que puede cerrarse mientras sigue sonando. */
private object Headphones : BroadcastReceiver() {
    private var channel: MethodChannel? = null

    fun watch(context: Context, engine: FlutterEngine) {
        if (channel == null) {
            ContextCompat.registerReceiver(
                context,
                this,
                IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                ContextCompat.RECEIVER_NOT_EXPORTED,
            )
        }
        channel = MethodChannel(engine.dartExecutor.binaryMessenger, "app/sistema")
    }

    override fun onReceive(context: Context, intent: Intent) {
        channel?.invokeMethod("auriculares", null)
    }
}
