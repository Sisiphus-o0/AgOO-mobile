package expo.modules.transfernotification

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper

// Service de premier plan affiché pendant les transferts de fichiers.
//
// Tant qu'il tourne, Android considère l'app comme active : il ne la met
// pas en veille au bout de quelques minutes en arrière-plan, ce qui
// couperait un long envoi. La notification (« Envoi de rapport.pdf »,
// avec l'avancement) est obligatoire pour ce type de service.
//
// Règles d'Android respectées ici :
// - le service ne peut démarrer que si l'app est au premier plan
//   (Android 12+) : la file d'envois le démarre depuis l'app, et le garde
//   d'un fichier à l'autre ; s'il est refusé, le transfert continue sans ;
// - startForeground doit suivre le démarrage de peu : il est appelé dès
//   onStartCommand, avant tout arrêt demandé entre-temps ;
// - Android 15 limite ce type de service à 6 h par jour : onTimeout
//   l'arrête proprement.
//
// Tout l'état est lu et modifié sur le fil principal.
class TransferService : Service() {
  companion object {
    private const val CHANNEL_ID = "agoo-transfers"
    private const val NOTIFICATION_ID = 4107

    private val mainHandler = Handler(Looper.getMainLooper())

    private data class Info(val title: String, val text: String, val progress: Int, val download: Boolean)

    private var current = Info("", "", -1, false)
    // L'app veut la notification (entre show et hide).
    private var wanted = false
    // Service démarré et au premier plan.
    private var instance: TransferService? = null

    fun show(context: Context, title: String, text: String, progress: Int, download: Boolean) {
      val app = context.applicationContext
      mainHandler.post {
        current = Info(title, text, progress.coerceIn(-1, 100), download)
        if (wanted) {
          // Déjà demandé : simple mise à jour (le service, s'il n'a pas
          // encore démarré, lira `current` à son démarrage).
          instance?.refresh()
          return@post
        }
        wanted = true
        ensureChannel(app)
        try {
          val intent = Intent(app, TransferService::class.java)
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            app.startForegroundService(intent)
          } else {
            app.startService(intent)
          }
        } catch (e: Exception) {
          // Android 12+ : démarrage refusé, l'app n'est pas au premier
          // plan. Le transfert continue sans notification.
          wanted = false
        }
      }
    }

    fun hide() {
      mainHandler.post {
        if (!wanted) return@post
        wanted = false
        // Pas encore démarré : onStartCommand verra `wanted` à false et
        // s'arrêtera aussitôt après startForeground.
        instance?.finish()
      }
    }

    private fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(NotificationManager::class.java) ?: return
      if (manager.getNotificationChannel(CHANNEL_ID) != null) return
      // Importance basse : ni son ni vibration, visible dans le volet.
      val channel = NotificationChannel(CHANNEL_ID, "Transferts de fichiers", NotificationManager.IMPORTANCE_LOW)
      channel.description = "Envois et téléchargements en cours"
      channel.setShowBadge(false)
      manager.createNotificationChannel(channel)
    }

    private fun build(context: Context, info: Info): Notification {
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(context)
      }
      builder
        .setSmallIcon(if (info.download) android.R.drawable.stat_sys_download else android.R.drawable.stat_sys_upload)
        .setContentTitle(info.title)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
        .setCategory(Notification.CATEGORY_PROGRESS)
        .setProgress(100, info.progress.coerceAtLeast(0), info.progress < 0)
      if (info.text.isNotEmpty()) builder.setContentText(info.text)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        // Affichée tout de suite (sinon Android peut attendre 10 s).
        builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
      }
      // Toucher la notification rouvre l'app.
      context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { launch ->
        launch.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED
        builder.setContentIntent(
          PendingIntent.getActivity(
            context,
            0,
            launch,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
          )
        )
      }
      return builder.build()
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val notification = build(this, current)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (e: Exception) {
      // Refusé (app passée en arrière-plan entre-temps, limite quotidienne
      // d'Android 15 atteinte...) : on abandonne la notification.
      wanted = false
      stopSelf()
      return START_NOT_STICKY
    }
    instance = this
    if (!wanted) finish()
    // Si Android arrête l'app, le service ne redémarre pas seul : la file
    // d'envois reprendra au prochain lancement.
    return START_NOT_STICKY
  }

  fun refresh() {
    val manager = getSystemService(NotificationManager::class.java) ?: return
    manager.notify(NOTIFICATION_ID, build(this, current))
  }

  fun finish() {
    if (instance === this) instance = null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(Service.STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
    stopSelf()
  }

  // Android 15+ : durée quotidienne autorisée épuisée. Le service doit
  // s'arrêter dans les secondes qui suivent ; le transfert continue tant
  // que l'app reste ouverte.
  override fun onTimeout(startId: Int, fgsType: Int) {
    wanted = false
    finish()
  }

  override fun onDestroy() {
    // Arrêté par le système (et non par finish) : un prochain show doit
    // pouvoir le redémarrer.
    if (instance === this) {
      instance = null
      wanted = false
    }
    super.onDestroy()
  }
}
