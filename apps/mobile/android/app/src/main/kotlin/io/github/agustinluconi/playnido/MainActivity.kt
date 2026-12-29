package io.github.agustinluconi.playnido

import android.app.PictureInPictureParams
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.AudioManager
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.util.Rational
import androidx.annotation.RequiresApi
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import com.ryanheise.audioservice.AudioServiceActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import kotlin.concurrent.thread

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
                    "elegirImagen" -> pickPicture(result)
                    else -> result.notImplemented()
                }
            }
        }
        Headphones.watch(applicationContext, flutterEngine)
    }

    /** El selector de Android: la app solo ve la imagen elegida y no necesita permisos. */
    @Suppress("DEPRECATION")
    private fun pickPicture(result: MethodChannel.Result) {
        picking?.success(null)
        picking = result
        val photos = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Intent(MediaStore.ACTION_PICK_IMAGES)
        } else {
            Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE)
        }
        // Sin esto, elegir una imagen contaría como salir de la app y el video quedaría flotando.
        photos.setType("image/*").addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION)
        try {
            startActivityForResult(photos, PICK_PICTURE)
        } catch (error: ActivityNotFoundException) {
            finishPicking { it.error("ilegible", error.message, null) }
        }
    }

    @Deprecated("Deprecated in Java")
    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != PICK_PICTURE) return
        val source = data?.data
        if (resultCode != RESULT_OK || source == null) return finishPicking { it.success(null) }
        val resolver = applicationContext.contentResolver
        thread(name = "achicar-imagen") {
            val jpeg = runCatching { Pictures.shrink(resolver, source) }
            runOnUiThread {
                finishPicking { result ->
                    jpeg.fold(result::success) { result.error("ilegible", it.message, null) }
                }
            }
        }
    }

    private fun finishPicking(answer: (MethodChannel.Result) -> Unit) {
        val result = picking ?: return
        picking = null
        answer(result)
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

        const val PICK_PICTURE = 41
        var picking: MethodChannel.Result? = null
    }
}

private object Pictures {
    private const val SIDE = 1280

    /** La imagen derecha, de no más de [SIDE] de lado y en JPEG: así sube rápido. */
    fun shrink(resolver: ContentResolver, source: Uri): ByteArray {
        val picture = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, source)) { decoder, info, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val largest = maxOf(info.size.width, info.size.height)
                if (largest > SIDE) {
                    decoder.setTargetSize(
                        maxOf(1, info.size.width * SIDE / largest),
                        maxOf(1, info.size.height * SIDE / largest),
                    )
                }
            }
        } else {
            decodeOld(resolver, source)
        }
        // JPEG no tiene transparencia: sin esto quedaría negra.
        val flat = Bitmap.createBitmap(picture.width, picture.height, Bitmap.Config.ARGB_8888)
        Canvas(flat).apply {
            drawColor(Color.WHITE)
            drawBitmap(picture, 0f, 0f, null)
        }
        return ByteArrayOutputStream().also { flat.compress(Bitmap.CompressFormat.JPEG, 90, it) }.toByteArray()
    }

    /** Antes de Android 9 hay que achicarla y enderezarla a mano. */
    private fun decodeOld(resolver: ContentResolver, source: Uri): Bitmap {
        fun <T> read(use: (InputStream) -> T): T =
            (resolver.openInputStream(source) ?: throw IOException("No se pudo abrir")).use(use)

        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        read { BitmapFactory.decodeStream(it, null, options) }
        options.inJustDecodeBounds = false
        options.inSampleSize = maxOf(1, maxOf(options.outWidth, options.outHeight) / SIDE)
        val picture = read { BitmapFactory.decodeStream(it, null, options) }
            ?: throw IOException("No es una imagen")
        val turned = when (
            read { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) }
        ) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f
            ExifInterface.ORIENTATION_ROTATE_180 -> 180f
            ExifInterface.ORIENTATION_ROTATE_270 -> 270f
            else -> return picture
        }
        val matrix = Matrix().apply { postRotate(turned) }
        return Bitmap.createBitmap(picture, 0, 0, picture.width, picture.height, matrix, true)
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
