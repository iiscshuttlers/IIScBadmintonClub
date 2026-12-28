package shuttlers.iisc.com;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.res.Configuration;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;
import com.getcapacitor.WebViewListener;
import androidx.activity.EdgeToEdge;

public class MainActivity extends BridgeActivity {
  private static final String TAG = "MainActivity";
  private static final int MAX_WEBVIEW_RESTARTS = 3;
  private static final long WEBVIEW_RESTART_WINDOW_MS = 60_000;

  // Static: they must outlive the activity that each restart replaces.
  private static long restartWindowStart = 0;
  private static int restartsInWindow = 0;

  private boolean visible = false;
  private boolean restartWhenVisible = false;

  @Override
  public void onCreate(android.os.Bundle savedInstanceState) {
    EdgeToEdge.enable(this);
    registerPlugin(UmpireBackgroundPlugin.class);
    registerPlugin(MatchAlarmPlugin.class);
    registerPlugin(PipPlugin.class);
    registerPlugin(PlayerMotionPlugin.class);
    registerPlugin(WidgetManagerPlugin.class);

    registerPlugin(MediaPermissionsPlugin.class);
    bridgeBuilder.addWebViewListener(new WebViewListener() {
      @Override
      public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
        return recoverWebView(detail.didCrash());
      }
    });
    super.onCreate(savedInstanceState);
    if (getSupportActionBar() != null) {
      getSupportActionBar().hide();
    }
    createNotificationChannels();
  }

  @Override
  public void onStart() {
    super.onStart();
    visible = true;
    if (restartWhenVisible) restartActivity();
  }

  @Override
  public void onStop() {
    visible = false;
    super.onStop();
  }

  /**
   * The web page runs in its own process, which Android kills when memory is
   * short. Unhandled, that closes the whole app. Start the screen again with a
   * new WebView instead; RoutePersistence then reopens the page the user was on.
   *
   * @return false (let the app close) once restarting has not helped
   */
  private boolean recoverWebView(boolean crashed) {
    long now = SystemClock.elapsedRealtime();
    if (restartWindowStart == 0 || now - restartWindowStart > WEBVIEW_RESTART_WINDOW_MS) {
      restartWindowStart = now;
      restartsInWindow = 0;
    }
    if (++restartsInWindow > MAX_WEBVIEW_RESTARTS) {
      Log.e(TAG, "WebView keeps dying; giving up");
      return false;
    }
    Log.w(TAG, "WebView process gone (" + (crashed ? "crash" : "killed by the system") + "); restarting the screen");
    // In the background, wait: loading the page again now would only use up
    // the memory Android was trying to free.
    if (visible) restartActivity();
    else restartWhenVisible = true;
    return true;
  }

  private void restartActivity() {
    restartWhenVisible = false;
    // Drop the link or notification that first opened the app, or the new
    // screen would open it again instead of the page the user was on.
    setIntent(new Intent(Intent.ACTION_MAIN).setClass(this, MainActivity.class));
    recreate();
  }

  @Override
  public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
    super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
    PluginHandle handle = getBridge().getPlugin("Pip");
    if (handle != null && handle.getInstance() instanceof PipPlugin) {
      ((PipPlugin) handle.getInstance()).notifyPipModeChanged(isInPictureInPictureMode);
    }
  }

  private Uri soundUri(String filename) {
    return Uri.parse("android.resource://" + getPackageName() + "/raw/" + filename);
  }

  private AudioAttributes audioAttrs() {
    return new AudioAttributes.Builder()
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .setUsage(AudioAttributes.USAGE_NOTIFICATION)
      .build();
  }

  private void createNotificationChannels() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

    NotificationManager mgr = getSystemService(NotificationManager.class);
    AudioAttributes attrs = audioAttrs();

    // Smash sound — match logged by opponent
    NotificationChannel smash = new NotificationChannel(
      "notify_smash", "Match notifications", NotificationManager.IMPORTANCE_HIGH);
    smash.setDescription("New matches logged against you");
    smash.setSound(soundUri("smash"), attrs);
    mgr.createNotificationChannel(smash);

    // Point sound — match confirmed
    NotificationChannel point = new NotificationChannel(
      "notify_point", "Match confirmations", NotificationManager.IMPORTANCE_HIGH);
    point.setDescription("When your match result is confirmed");
    point.setSound(soundUri("point"), attrs);
    mgr.createNotificationChannel(point);

    // Serve sound — match request / ping
    NotificationChannel serve = new NotificationChannel(
      "notify_serve", "Match requests", NotificationManager.IMPORTANCE_HIGH);
    serve.setDescription("Pings and match requests from other players");
    serve.setSound(soundUri("serve"), attrs);
    mgr.createNotificationChannel(serve);

    // Whistle sound — announcements, live matches, admin push
    NotificationChannel whistle = new NotificationChannel(
      "notify_whistle", "Announcements", NotificationManager.IMPORTANCE_DEFAULT);
    whistle.setDescription("Club announcements and live match alerts");
    whistle.setSound(soundUri("whistle"), attrs);
    mgr.createNotificationChannel(whistle);

    // Victory sound — top-10, buddy accepted, ELO milestone
    NotificationChannel victory = new NotificationChannel(
      "notify_victory", "Achievements", NotificationManager.IMPORTANCE_DEFAULT);
    victory.setDescription("ELO milestones, top-10, buddy requests");
    victory.setSound(soundUri("victory"), attrs);
    mgr.createNotificationChannel(victory);

    // Weekly digest — silent (low importance, no sound)
    NotificationChannel weekly = new NotificationChannel(
      "notify_weekly", "Weekly digest", NotificationManager.IMPORTANCE_LOW);
    weekly.setDescription("Weekly platform activity summary");
    mgr.createNotificationChannel(weekly);

    // Find & Lost — whistle
    NotificationChannel findLost = new NotificationChannel(
      "notify_find_lost", "Find & Lost posts", NotificationManager.IMPORTANCE_DEFAULT);
    findLost.setDescription("Updates on lost and found items");
    findLost.setSound(soundUri("whistle"), attrs);
    mgr.createNotificationChannel(findLost);
  }
}
