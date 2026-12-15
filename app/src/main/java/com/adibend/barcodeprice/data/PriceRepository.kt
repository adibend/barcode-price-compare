package com.adibend.barcodeprice.data

import android.content.Context
import com.adibend.barcodeprice.BuildConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import javax.inject.Inject
import javax.inject.Singleton

interface PriceRepository {
    /** Loads the newest price list available on the phone. */
    suspend fun load(): PriceData

    /** Downloads the latest price list from the web and returns it. */
    suspend fun refresh(): PriceData
}

/**
 * Keeps the price list in app storage. The APK ships with the list that was
 * current when it was built; "Refresh" downloads the daily list.
 */
@Singleton
class DefaultPriceRepository @Inject constructor(
    @ApplicationContext private val context: Context,
) : PriceRepository {

    private val downloaded get() = File(context.filesDir, FILE_NAME)

    override suspend fun load(): PriceData = withContext(Dispatchers.IO) {
        val file = downloaded
        if (file.exists()) {
            runCatching { file.inputStream().use(PriceIndexParser::parseGzip) }
                .onSuccess { return@withContext it }
                .onFailure { file.delete() }
        }
        // The build tools unzip "prices.tsv.gz" into "prices.tsv" inside the APK.
        listOf(BUNDLED_FILE_NAME, FILE_NAME).firstNotNullOfOrNull { name ->
            runCatching { context.assets.open(name).use(PriceIndexParser::parseAny) }.getOrNull()
        } ?: PriceData.EMPTY
    }

    override suspend fun refresh(): PriceData = withContext(Dispatchers.IO) {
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
        val data = temp.inputStream().use(PriceIndexParser::parseGzip)
        if (!temp.renameTo(downloaded)) {
            temp.copyTo(downloaded, overwrite = true)
            temp.delete()
        }
        data
    }

    private companion object {
        const val FILE_NAME = "prices.tsv.gz"
        const val BUNDLED_FILE_NAME = "prices.tsv"
    }
}
