package com.adibend.barcodeprice.data

import android.content.Context
import com.adibend.barcodeprice.BuildConfig
import com.adibend.barcodeprice.data.victory.VictorySource
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import javax.inject.Inject
import javax.inject.Singleton

/** What a refresh managed to update. */
data class RefreshOutcome(
    val data: PriceData,
    val mainListUpdated: Boolean,
    val victoryUpdated: Boolean,
)

interface PriceRepository {
    /** Loads the newest price list available on the phone. */
    suspend fun load(): PriceData

    /**
     * Downloads the daily list from GitHub and Victory's prices from Victory's
     * own site. Throws only when both fail.
     */
    suspend fun refresh(): RefreshOutcome
}

/**
 * Keeps the price lists in app storage. The APK ships with the list that was
 * current when it was built; "Refresh" downloads newer ones.
 */
@Singleton
class DefaultPriceRepository @Inject constructor(
    @ApplicationContext private val context: Context,
    private val victorySource: VictorySource,
) : PriceRepository {

    private val downloaded get() = File(context.filesDir, FILE_NAME)
    private val victoryFile get() = File(context.filesDir, VICTORY_FILE_NAME)

    override suspend fun load(): PriceData = withContext(Dispatchers.IO) {
        loadMain().mergedWith(readOrDelete(victoryFile) ?: PriceData.EMPTY)
    }

    private fun loadMain(): PriceData {
        readOrDelete(downloaded)?.let { return it }
        // The build tools unzip "prices.tsv.gz" into "prices.tsv" inside the APK.
        return listOf(BUNDLED_FILE_NAME, FILE_NAME).firstNotNullOfOrNull { name ->
            runCatching { context.assets.open(name).use(PriceIndexParser::parseAny) }.getOrNull()
        } ?: PriceData.EMPTY
    }

    private fun readOrDelete(file: File): PriceData? {
        if (!file.exists()) return null
        return runCatching { file.inputStream().use(PriceIndexParser::parseAny) }
            .onFailure { file.delete() }
            .getOrNull()
    }

    override suspend fun refresh(): RefreshOutcome = withContext(Dispatchers.IO) {
        val main = runCatching { downloadMainList() }
        val victory = runCatching { downloadVictory() }
        if (main.isFailure && victory.isFailure) {
            throw main.exceptionOrNull() ?: IOException("Download failed")
        }
        RefreshOutcome(load(), main.isSuccess, victory.isSuccess)
    }

    private fun downloadMainList() {
        val temp = File(context.cacheDir, "$FILE_NAME.download")
        val connection = URL(BuildConfig.PRICE_DATA_URL).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 15_000
            connection.readTimeout = 60_000
            connection.instanceFollowRedirects = true
            if (connection.responseCode != HttpURLConnection.HTTP_OK) {
                throw IOException("Server answered ${connection.responseCode}")
            }
            connection.inputStream.use { input -> temp.outputStream().use { input.copyTo(it) } }
        } finally {
            connection.disconnect()
        }
        // Only replace the current list once the new one reads correctly.
        temp.inputStream().use(PriceIndexParser::parseAny)
        replace(temp, downloaded)
    }

    private fun downloadVictory() {
        val text = victorySource.fetchPriceListText()
        val temp = File(context.cacheDir, "$VICTORY_FILE_NAME.download")
        temp.writeText(text, Charsets.UTF_8)
        temp.inputStream().use(PriceIndexParser::parseAny)
        replace(temp, victoryFile)
    }

    private fun replace(temp: File, target: File) {
        if (!temp.renameTo(target)) {
            temp.copyTo(target, overwrite = true)
            temp.delete()
        }
    }

    private companion object {
        const val FILE_NAME = "prices.tsv.gz"
        const val BUNDLED_FILE_NAME = "prices.tsv"
        const val VICTORY_FILE_NAME = "victory.tsv"
    }
}
