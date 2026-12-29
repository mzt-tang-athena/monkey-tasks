package expo.modules.firstletters;

import android.text.TextUtils;
import com.facebook.react.views.text.ReactTextUpdate;
import com.facebook.react.views.textinput.ReactEditText;
import com.facebook.react.views.textinput.ReactTextInputManager;

public class FirstLettersTextInputManager extends ReactTextInputManager {
  @Override
  public void updateExtraData(ReactEditText view, Object extraData) {
    if (extraData instanceof ReactTextUpdate update
        && TextUtils.isEmpty(update.getText())
        && isUntouched(view)) {
      view.setBreakStrategy(update.getTextBreakStrategy());
    } else {
      super.updateExtraData(view, extraData);
    }
  }

  private static boolean isUntouched(ReactEditText view) {
    return TextUtils.isEmpty(view.getText()) && view.canUpdateWithEventCount(0);
  }
}
