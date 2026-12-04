package expo.modules.transfernotification

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Notification de transfert (Android) : appelée depuis
// src/transferNotification.ts. Les appels sont transmis au fil principal,
// où vit le service.
class TransferNotificationModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TransferNotification")

    // Affiche ou met à jour la notification. progress : 0 à 100, ou -1
    // si l'avancement est inconnu. kind : "upload" ou "download" (icône).
    Function("show") { title: String, text: String, progress: Int, kind: String ->
      val context = appContext.reactContext
      if (context != null) {
        TransferService.show(context, title, text, progress, kind == "download")
      }
    }

    // Retire la notification et arrête le service.
    Function("hide") {
      TransferService.hide()
    }
  }
}
