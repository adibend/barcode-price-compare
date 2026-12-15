package com.adibend.barcodeprice.settings

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

/** The app's own language choice, independent of the phone's language. */
enum class AppLanguage(val tag: String?) {
    SYSTEM(null),
    HEBREW("iw"),
    ENGLISH("en"),
}

object LanguageSettings {
    private const val PREFS = "settings"
    private const val KEY = "language"

    fun get(context: Context): AppLanguage {
        val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
        return AppLanguage.entries.firstOrNull { it.name == saved } ?: AppLanguage.SYSTEM
    }

    fun set(context: Context, language: AppLanguage) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY, language.name)
            .apply()
    }

    /** Returns a context that uses the chosen language (call from attachBaseContext). */
    fun wrap(base: Context): Context {
        val tag = get(base).tag ?: return base
        val locale = Locale.forLanguageTag(tag)
        Locale.setDefault(locale)
        val config = Configuration(base.resources.configuration)
        config.setLocale(locale)
        config.setLayoutDirection(locale)
        return base.createConfigurationContext(config)
    }
}
