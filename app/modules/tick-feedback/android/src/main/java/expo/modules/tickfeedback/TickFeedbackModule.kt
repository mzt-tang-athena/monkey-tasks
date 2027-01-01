package expo.modules.tickfeedback

import android.media.AudioAttributes
import android.media.SoundPool
import android.os.Build
import android.view.HapticFeedbackConstants
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TickFeedbackModule : Module() {
  private var pool: SoundPool? = null
  private val loaded = mutableMapOf<String, Int>()

  override fun definition() = ModuleDefinition {
    Name("TickFeedback")

    Function("buzz") {
      val view = appContext.currentActivity?.window?.decorView
      val effect =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM
        else HapticFeedbackConstants.CONTEXT_CLICK
      view?.post { view.performHapticFeedback(effect) }
      Unit
    }

    Function("loadSounds") { files: List<String> ->
      val context = appContext.reactContext ?: return@Function
      val player = pool ?: newPool().also { pool = it }
      for (file in files - loaded.keys) {
        val resource = context.resources.getIdentifier(file, "raw", context.packageName)
        loaded[file] = player.load(context, resource, 1)
      }
    }

    Function("playSound") { file: String ->
      loaded[file]?.let { pool?.play(it, 1f, 1f, 1, 0, 1f) }
      Unit
    }

    OnDestroy {
      pool?.release()
      pool = null
      loaded.clear()
    }
  }

  private fun newPool(): SoundPool =
    SoundPool.Builder()
      .setMaxStreams(4)
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
      )
      .build()
}
