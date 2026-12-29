package expo.modules.firstletters;

import android.text.TextUtils;
import com.facebook.react.bridge.JavaOnlyArray;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.views.text.ReactTextUpdate;
import com.facebook.react.views.textinput.ReactEditText;
import com.facebook.react.views.textinput.ReactTextInputManager;

public class FirstLettersTextInputManager extends ReactTextInputManager {
  @Override
  public void updateExtraData(ReactEditText view, Object extraData) {
    if (extraData instanceof ReactTextUpdate update && isEmptyOverUntouched(update.getText(), view)) {
      view.setBreakStrategy(update.getTextBreakStrategy());
    } else {
      super.updateExtraData(view, extraData);
    }
  }

  @Override
  public void receiveCommand(ReactEditText view, String commandId, ReadableArray args) {
    if (commandId.equals("setTextAndSelection") && isEmptyOverUntouched(args.getString(1), view)) {
      super.receiveCommand(view, commandId, selectionOnly(args));
    } else {
      super.receiveCommand(view, commandId, args);
    }
  }

  private static boolean isEmptyOverUntouched(CharSequence text, ReactEditText view) {
    return TextUtils.isEmpty(text)
        && TextUtils.isEmpty(view.getText())
        && view.canUpdateWithEventCount(0);
  }

  private static ReadableArray selectionOnly(ReadableArray args) {
    return JavaOnlyArray.of(args.getInt(0), null, args.getInt(2), args.getInt(3));
  }
}
