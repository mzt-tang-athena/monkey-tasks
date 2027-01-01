package dev.monkey.latekeyboard;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.inputmethodservice.InputMethodService;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;

public final class LateKeyboard extends InputMethodService {
  private static final String TAG = "LateKeyboard";
  private static final String LATE = "dev.monkey.latekeyboard.LATE";
  private static final String TYPE = "dev.monkey.latekeyboard.TYPE";
  private static final String COMPOSE = "dev.monkey.latekeyboard.COMPOSE";
  private static final String CORRECT = "dev.monkey.latekeyboard.CORRECT";
  private static final String ERASE = "dev.monkey.latekeyboard.ERASE";
  private static final int HEIGHT = 700;

  private final Handler main = new Handler(Looper.getMainLooper());
  private long lateMs = 0;
  private long waitedMs = 0;

  private final BroadcastReceiver orders =
      new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
          InputConnection field = getCurrentInputConnection();
          String text = intent.getStringExtra("text");
          switch (intent.getAction()) {
            case LATE -> lateMs = intent.getIntExtra("ms", 0);
            case TYPE -> text.chars().forEach(key -> field.commitText(Character.toString(key), 1));
            case COMPOSE -> {
              for (int end = 1; end <= text.length(); end++) {
                field.setComposingText(text.substring(0, end), 1);
              }
            }
            case CORRECT -> field.commitText(text, 1);
            case ERASE -> field.deleteSurroundingText(intent.getIntExtra("letters", 1), 0);
          }
          setResultCode(1);
        }
      };

  @Override
  public void onCreate() {
    super.onCreate();
    IntentFilter filter = new IntentFilter(LATE);
    filter.addAction(TYPE);
    filter.addAction(COMPOSE);
    filter.addAction(CORRECT);
    filter.addAction(ERASE);
    registerReceiver(orders, filter, Context.RECEIVER_EXPORTED);
  }

  @Override
  public void onDestroy() {
    unregisterReceiver(orders);
    super.onDestroy();
  }

  @Override
  public AbstractInputMethodImpl onCreateInputMethodInterface() {
    return new InputMethodImpl() {
      @Override
      public void startInput(InputConnection field, EditorInfo info) {
        Log.i(TAG, "start asked, " + info.packageName + " type " + info.inputType);
        long askedAt = SystemClock.uptimeMillis();
        Runnable start =
            () -> {
              waitedMs = SystemClock.uptimeMillis() - askedAt;
              super.startInput(field, info);
            };
        if (lateMs == 0) {
          start.run();
          return;
        }
        main.postDelayed(start, lateMs);
      }
    };
  }

  @Override
  public void onStartInput(EditorInfo info, boolean restarting) {
    String what = restarting ? "restart handled, " : "start handled, ";
    String wait = restarting ? "" : " after " + waitedMs + " ms";
    Log.i(TAG, what + info.packageName + " type " + info.inputType + wait);
  }

  @Override
  public View onCreateInputView() {
    View keys =
        new View(this) {
          @Override
          protected void onMeasure(int width, int height) {
            setMeasuredDimension(View.MeasureSpec.getSize(width), HEIGHT);
          }
        };
    keys.setBackgroundColor(Color.DKGRAY);
    return keys;
  }

  @Override
  public boolean onEvaluateFullscreenMode() {
    return false;
  }
}
