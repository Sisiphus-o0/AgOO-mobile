package expo.modules.networkconfig

import android.app.Application
import android.content.Context
import com.facebook.react.modules.network.OkHttpClientProvider
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import okhttp3.Dns
import java.net.Inet4Address
import java.net.InetAddress
import java.util.concurrent.TimeUnit

// Client HTTP des requêtes d'API (fetch d'Expo et XMLHttpRequest).
//
// Par défaut, React Native crée un client OkHttp SANS délai de connexion,
// et OkHttp 4 essaie les adresses du serveur l'une après l'autre. Si le
// serveur publie une adresse IPv6 injoignable depuis le réseau mobile, la
// connexion y reste bloquée indéfiniment (le navigateur, lui, bascule
// aussitôt en IPv4), et la requête finit annulée par le délai global de
// l'app. Ici : IPv4 essayé en premier, et 10 s maximum par adresse pour
// établir la connexion (comme le client Python de référence), avant de
// passer à la suivante. Le délai de lecture reste géré côté JS.
class NetworkConfigPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(
      object : ApplicationLifecycleListener {
        override fun onCreate(application: Application) {
          OkHttpClientProvider.setOkHttpClientFactory {
            OkHttpClientProvider.createClientBuilder(application)
              .connectTimeout(CONNECT_TIMEOUT_S, TimeUnit.SECONDS)
              .dns(Ipv4FirstDns)
              .build()
          }
        }
      }
    )

  private object Ipv4FirstDns : Dns {
    override fun lookup(hostname: String): List<InetAddress> =
      Dns.SYSTEM.lookup(hostname).sortedBy { if (it is Inet4Address) 0 else 1 }
  }

  private companion object {
    const val CONNECT_TIMEOUT_S = 10L
  }
}
