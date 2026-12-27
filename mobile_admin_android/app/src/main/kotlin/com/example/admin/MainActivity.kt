package com.example.admin

/**
 * Main screen structural skeleton (template only).
 * Screens:
 *  1. Pairing screen (one-time pair code + key fingerprint)
 *  2. Biometric lock screen (BiometricPrompt + auto-lock on background)
 *  3. Hardened admin container (FLAG_SECURE, privacy curtain, strict HTTPS allowlist)
 */
class MainActivity {
    fun showPairScreen() = Unit
    fun showLockScreen() = Unit
    fun showDashboardContainer() = Unit
}
