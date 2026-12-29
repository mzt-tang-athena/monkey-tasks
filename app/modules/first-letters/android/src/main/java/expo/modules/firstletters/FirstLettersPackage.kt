package expo.modules.firstletters

import com.facebook.react.ReactPackage
import com.facebook.react.ViewManagerOnDemandReactPackage
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.views.textinput.ReactTextInputManager

class FirstLettersPackage : ReactPackage, ViewManagerOnDemandReactPackage {
  override fun createViewManagers(
    reactContext: ReactApplicationContext,
  ): List<ViewManager<in Nothing, in Nothing>> = listOf(FirstLettersTextInputManager())

  override fun getViewManagerNames(reactContext: ReactApplicationContext): Collection<String> =
    listOf(ReactTextInputManager.REACT_CLASS)

  override fun createViewManager(
    reactContext: ReactApplicationContext,
    viewManagerName: String,
  ): ViewManager<in Nothing, in Nothing>? =
    if (viewManagerName == ReactTextInputManager.REACT_CLASS) FirstLettersTextInputManager() else null
}
