package com.example.admin

/**
 * Hardware keystore authentication skeleton (template only — not wired to any server).
 * Intended design:
 *  - Non-exportable ECDSA P-256 keypair inside AndroidKeyStore
 *  - Single-use pairing code enrollment
 *  - Challenge-response signature login
 */
object AuthManager {
    const val PLACEHOLDER_ORIGIN = "https://example.invalid"

    fun ensureHardwareKeyPair(): Unit =
        throw UnsupportedOperationException("Template stub: implement AndroidKeyStore key generation.")

    fun registerDevice(pairCode: String, deviceLabel: String): Nothing =
        throw UnsupportedOperationException("Template stub: no backend configured.")

    fun signChallenge(deviceId: String, nonce: String): String =
        throw UnsupportedOperationException("Template stub: implement SHA256withECDSA signing.")
}
