package com.microsoft.reacttestapp

import android.content.Intent

/**
 * Custom MainActivity that extends RNTA's base to handle new intents delivered to the
 * existing activity (launchMode=singleTask).
 * This file shadows the one in node_modules/react-native-test-app.
 */
class MainActivity : com.facebook.react.ReactActivity() {

    companion object {
        const val REQUEST_CODE_PERMISSIONS = 42
    }

    private val testApp: TestApp
        get() = application as TestApp

    /**
     * Called instead of onCreate when a new intent is delivered to the running activity.
     */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent) // ReactActivity handles sending to Linking module
        setIntent(intent) // Update current intent
    }

    override fun getMainComponentName(): String? {
        return testApp.manifest.singleApp ?: "example"
    }
}
