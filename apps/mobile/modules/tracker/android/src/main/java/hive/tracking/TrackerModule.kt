package hive.tracking

import android.app.*
import android.content.Intent
import android.location.*
import android.os.*
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.Promise
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.json.JSONObject

private abstract class FixListener : LocationListener {
    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
    override fun onProviderEnabled(provider: String) {}
    override fun onProviderDisabled(provider: String) {}
}

class TrackerModule : Module() {
    private val app get() = requireNotNull(appContext.reactContext)

    override fun definition() = ModuleDefinition {
        Name("HiveTracker")
        Function("current") { Tracker.current }
        AsyncFunction("locate") { promise: Promise ->
            val manager = app.getSystemService(LocationManager::class.java)
            val handler = Handler(Looper.getMainLooper())
            val listener = object : FixListener() {
                override fun onLocationChanged(fix: Location) {
                    handler.removeCallbacksAndMessages(null)
                    manager.removeUpdates(this)
                    promise.resolve(listOf(fix.latitude, fix.longitude))
                }
            }
            check(manager.isProviderEnabled(LocationManager.GPS_PROVIDER)) { "Turn on device location." }
            handler.postDelayed({
                manager.removeUpdates(listener)
                promise.reject("GPS", "GPS timed out. Move outdoors and try again.", null)
            }, 20000)
            manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, listener, Looper.getMainLooper())
        }
        AsyncFunction("start") { id: String, url: String, token: String, started: Double, ends: Double ->
            val intent = Intent(app, Tracker::class.java)
                .putExtra("id", id).putExtra("url", url).putExtra("token", token)
                .putExtra("started", started.toLong()).putExtra("ends", ends.toLong())
            if (Build.VERSION.SDK_INT >= 26) app.startForegroundService(intent)
            else app.startService(intent)
            Unit
        }
        Function("stop") { id: String ->
            if (Tracker.current == id) app.stopService(Intent(app, Tracker::class.java))
            Unit
        }
    }
}

class Tracker : Service() {
    companion object {
        @Volatile var current: String? = null
    }
    private val channel = "hive-live"
    private val manager get() = getSystemService(LocationManager::class.java)
    private val handler = Handler(Looper.getMainLooper())
    private val notifications get() = getSystemService(NotificationManager::class.java)
    private var worker = Executors.newSingleThreadScheduledExecutor()
    @Volatile private var latest: Location? = null
    private val listener = object : FixListener() {
        override fun onLocationChanged(location: Location) { latest = location }
    }

    private fun notice(title: String, body: String): Notification {
        val open = PendingIntent.getActivity(this, 0,
            packageManager.getLaunchIntentForPackage(packageName), PendingIntent.FLAG_IMMUTABLE)
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, channel) else Notification.Builder(this)
        return builder.setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle(title).setContentText(body).setContentIntent(open)
            .setOngoing(true).setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PRIVATE)
            .addAction(android.R.drawable.ic_menu_view, "Check in / Stop", open).build()
    }

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent == null) return START_NOT_STICKY
        if (Build.VERSION.SDK_INT >= 26) notifications.createNotificationChannel(
            NotificationChannel(channel, "Sharing and check-ins", NotificationManager.IMPORTANCE_DEFAULT)
        )
        worker.shutdownNow()
        worker = Executors.newSingleThreadScheduledExecutor()
        handler.removeCallbacksAndMessages(null)
        val started = intent.getLongExtra("started", 0)
        val ends = intent.getLongExtra("ends", 0)
        val base = SystemClock.elapsedRealtime()
        val url = URL(intent.getStringExtra("url"))
        val token = intent.getStringExtra("token")
        latest = null
        try {
            startForeground(27, notice("Sharing location", "Waiting for a GPS fix"))
            manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 4000L, 0f, listener, Looper.getMainLooper())
        } catch (error: SecurityException) {
            stopSelf(startId)
            return START_NOT_STICKY
        }
        current = intent.getStringExtra("id")
        handler.postDelayed({ stopSelf(startId) }, (ends - started).coerceAtLeast(0))
        var due = 0L
        var reminded = 0L
        worker.scheduleWithFixedDelay({
            val elapsed = SystemClock.elapsedRealtime() - base
            val now = started + elapsed
            if (now >= ends) {
                stopSelf(startId)
                return@scheduleWithFixedDelay
            }
            var status = "Waiting for GPS"
            try {
                val level = getSystemService(BatteryManager::class.java)
                    .getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
                val payload = JSONObject().put("battery", if (level in 0..100) level else JSONObject.NULL)
                latest?.let { fix ->
                    val tick = fix.elapsedRealtimeNanos / 1000000 - base
                    if (tick >= 0 && elapsed - tick < 30000) {
                        val position = JSONObject().put("time", started + tick)
                            .put("latitude", fix.latitude).put("longitude", fix.longitude)
                        if (fix.hasAccuracy()) position.put("accuracy", fix.accuracy.toDouble())
                        if (fix.hasSpeed()) position.put("speed", fix.speed.toDouble())
                        payload.put("fix", position)
                        status = "Location shared with selected contacts"
                    }
                }
                val conn = url.openConnection() as HttpURLConnection
                try {
                    conn.requestMethod = "POST"
                    conn.instanceFollowRedirects = false
                    conn.connectTimeout = 4000
                    conn.readTimeout = 4000
                    conn.doOutput = true
                    conn.setRequestProperty("Authorization", "Bearer $token")
                    conn.setRequestProperty("Content-Type", "application/json")
                    conn.outputStream.use { it.write(payload.toString().toByteArray()) }
                    when (conn.responseCode) {
                        200 -> due = JSONObject(conn.inputStream.bufferedReader().use { it.readText() }).optLong("dueAt", 0)
                        401, 403, 410 -> { stopSelf(startId); return@scheduleWithFixedDelay }
                        else -> status = "Sync failed. Retrying…"
                    }
                } finally { conn.disconnect() }
            } catch (error: Exception) { status = "Offline. Retrying…" }
            if (!Thread.currentThread().isInterrupted) {
                val pending = due > 0 && due <= now
                val shouldVibrate = pending && reminded != due
                if (shouldVibrate) reminded = due
                handler.post {
                    if (current == intent.getStringExtra("id")) {
                        notifications.notify(27, notice(if (pending) "Check-in due" else "Sharing location", status))
                        if (shouldVibrate) getSystemService(Vibrator::class.java).vibrate(700L)
                    }
                }
            }
        }, 1, 10, TimeUnit.SECONDS)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        current = null
        manager.removeUpdates(listener)
        worker.shutdownNow()
        handler.removeCallbacksAndMessages(null)
        latest = null
        super.onDestroy()
    }
}
