package fr.ffdanse.connect.restorecredentials

import android.content.Context
import android.os.Build
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CreateRestoreCredentialRequest
import androidx.credentials.CreateRestoreCredentialResponse
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetRestoreCredentialOption
import androidx.credentials.RestoreCredential
import androidx.credentials.exceptions.NoCredentialException
import androidx.credentials.exceptions.restorecredential.E2eeUnavailableException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Android "Restore Credentials" (#1557, ADR-0031): the key pair Google Play
 * services carries to the user's next phone. Every call is silent.
 */
class RestoreCredentialsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  /** One operation at a time: a slow deletion must never land on a newer key. */
  private val mutex = Mutex()

  /** Out of every backup: a marker restored on the new phone would lie. */
  private fun marker(name: String) = File(context.noBackupFilesDir, name)

  /** This session's key is known to the server. */
  private val registered get() = marker("restore_key_registered")

  /**
   * A deletion that has not succeeded yet. Written first: a key that a
   * sign-out failed to delete is never offered again.
   */
  private val pendingClear get() = marker("restore_key_pending_clear")

  private suspend fun clear(manager: CredentialManager) {
    pendingClear.createNewFile()
    registered.delete()
    manager.clearCredentialState(
      ClearCredentialStateRequest(
        ClearCredentialStateRequest.TYPE_CLEAR_RESTORE_CREDENTIAL
      )
    )
    pendingClear.delete()
  }

  private suspend fun create(manager: CredentialManager, optionsJson: String): String {
    if (pendingClear.exists()) clear(manager)
    registered.delete()
    val response = try {
      manager.createCredential(context, CreateRestoreCredentialRequest(optionsJson))
    } catch (e: E2eeUnavailableException) {
      // No encrypted backup on this phone (no screen lock, backup off): the
      // key can still follow a direct transfer between two phones.
      manager.createCredential(
        context,
        CreateRestoreCredentialRequest(optionsJson, isCloudBackupEnabled = false)
      )
    }
    return (response as CreateRestoreCredentialResponse).responseJson
  }

  private suspend fun get(manager: CredentialManager, optionsJson: String): String? {
    if (pendingClear.exists()) {
      clear(manager)
      return null
    }
    return try {
      val response = manager.getCredential(
        context,
        GetCredentialRequest(listOf(GetRestoreCredentialOption(optionsJson)))
      )
      (response.credential as? RestoreCredential)?.authenticationResponseJson
    } catch (e: NoCredentialException) {
      null
    }
  }

  override fun definition() = ModuleDefinition {
    Name("RestoreCredentials")

    // The API needs Android 9; the app itself runs from Android 7.
    Constant("isSupported") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.P }

    Function("isRegistered") { registered.exists() }

    Function("markRegistered") { registered.createNewFile() }

    /** Creates this phone's key, replacing any other. Returns its public half. */
    AsyncFunction("create") Coroutine { optionsJson: String ->
      mutex.withLock { create(CredentialManager.create(context), optionsJson) }
    }

    /** Signs a challenge with the key received from the old phone, if any. */
    AsyncFunction("get") Coroutine { optionsJson: String ->
      mutex.withLock { get(CredentialManager.create(context), optionsJson) }
    }

    AsyncFunction("clear") Coroutine { ->
      // Before waiting for the lock: an app killed meanwhile still remembers.
      pendingClear.createNewFile()
      mutex.withLock { clear(CredentialManager.create(context)) }
    }
  }
}
