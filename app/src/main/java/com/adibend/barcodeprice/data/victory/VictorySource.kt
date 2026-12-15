package com.adibend.barcodeprice.data.victory

import android.util.Xml
import org.json.JSONArray
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.time.temporal.ChronoUnit
import javax.inject.Inject

/**
 * Victory publishes its prices on laibcatalog.co.il, which only answers
 * requests from Israel. GitHub's servers can't reach it, so the phone
 * downloads Victory's prices itself when you tap Refresh.
 */
class VictorySource @Inject constructor() {

    /** Returns Victory's prices in the app's price-list text format. */
    fun fetchPriceListText(): String {
        val listing = JSONArray(get("$BASE/webapi/api/getfiles?edi=$CHAIN_ID").use { it.readBytes().decodeToString() })
        val names = (0 until listing.length())
            .map { listing.getJSONObject(it) }
            .filter { it.optString("fileName").contains("PriceFull", ignoreCase = true) }
            .sortedByDescending { it.optString("fileDate") }
            .map { it.getString("fileName") }
            .distinctBy { storeOf(it) }
            .take(STORES)
        if (names.isEmpty()) throw IOException("Victory published no price files")

        val collector = ChainPriceCollector(CHAIN_KEY, CHAIN_NAME)
        for (name in names) {
            val items = ArrayList<PriceItem>()
            get("$BASE/webapi/$CHAIN_ID/$name").use { input ->
                PriceXmlReader.read(Xml.newPullParser(), input) { items += it }
            }
            collector.addStore(items.asSequence())
        }
        return collector.toPriceListText(Instant.now().truncatedTo(ChronoUnit.SECONDS).toString())
    }

    /** File names look like PriceFull<chain>-<subchain>-<store>-<date>... */
    private fun storeOf(fileName: String): String =
        fileName.split('-').getOrNull(2) ?: fileName

    private fun get(url: String): InputStream {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 20_000
        connection.readTimeout = 60_000
        if (connection.responseCode != HttpURLConnection.HTTP_OK) {
            connection.disconnect()
            throw IOException("Victory server answered ${connection.responseCode}")
        }
        return connection.inputStream
    }

    companion object {
        const val CHAIN_KEY = "victory"
        const val CHAIN_NAME = "ויקטורי Victory"
        private const val BASE = "https://laibcatalog.co.il"
        private const val CHAIN_ID = "7290696200003"
        private const val STORES = 4
    }
}
