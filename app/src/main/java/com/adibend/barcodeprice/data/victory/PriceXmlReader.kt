package com.adibend.barcodeprice.data.victory

import com.adibend.barcodeprice.data.Barcodes
import org.xmlpull.v1.XmlPullParser
import java.io.BufferedInputStream
import java.io.InputStream
import java.util.zip.GZIPInputStream
import java.util.zip.ZipInputStream

/** One priced item from a chain's PriceFull XML file. */
data class PriceItem(
    val barcode: String,
    val name: String,
    val manufacturer: String,
    val price: Double,
)

/**
 * Reads the price-transparency XML that chains publish (the same format the
 * daily GitHub job reads in data_pipeline/price_index.py). Any element with
 * ItemCode and ItemPrice children counts as an item, whatever its wrapper.
 */
object PriceXmlReader {

    /** Chains publish plain XML, gzip, or ZIP archives named .gz. */
    fun decompress(raw: InputStream): InputStream {
        val input = BufferedInputStream(raw)
        input.mark(4)
        val first = input.read()
        val second = input.read()
        input.reset()
        return when {
            first == 0x1f && second == 0x8b -> GZIPInputStream(input)
            first == 'P'.code && second == 'K'.code ->
                ZipInputStream(input).also { it.nextEntry }
            else -> input
        }
    }

    fun read(parser: XmlPullParser, raw: InputStream, onItem: (PriceItem) -> Unit) {
        parser.setInput(decompress(raw), null)
        var fields = HashMap<String, String>()
        var text = StringBuilder()
        var depth = 0
        var itemDepth = -1
        var event = parser.eventType
        while (event != XmlPullParser.END_DOCUMENT) {
            when (event) {
                XmlPullParser.START_TAG -> {
                    depth++
                    text = StringBuilder()
                    if (parser.name.equals("Item", true) || parser.name.equals("Product", true)) {
                        itemDepth = depth
                        fields = HashMap()
                    }
                }
                XmlPullParser.TEXT -> text.append(parser.text)
                XmlPullParser.END_TAG -> {
                    if (itemDepth != -1 && depth == itemDepth + 1) {
                        fields[parser.name.lowercase()] = text.toString().trim()
                    } else if (depth == itemDepth) {
                        toItem(fields)?.let(onItem)
                        itemDepth = -1
                    }
                    depth--
                }
            }
            event = parser.next()
        }
    }

    private fun toItem(fields: Map<String, String>): PriceItem? {
        // ItemType 0 marks the chain's internal codes (weighed produce etc.).
        if (fields["itemtype"] == "0") return null
        val barcode = Barcodes.normalize(fields["itemcode"].orEmpty()) ?: return null
        val price = fields["itemprice"]?.toDoubleOrNull()?.takeIf { it > 0 } ?: return null
        return PriceItem(
            barcode = barcode,
            name = clean(fields["itemname"] ?: fields["itemnm"]),
            manufacturer = clean(fields["manufacturername"] ?: fields["manufacturename"]),
            price = price,
        )
    }

    private fun clean(value: String?) = value.orEmpty().replace('\t', ' ').trim()
}

/** Collects store files for one chain into the app's price-list text format. */
class ChainPriceCollector(private val chainId: String, private val chainName: String) {

    private class Entry(val name: String, val manufacturer: String, var low: Double, var high: Double, var stores: Int)

    private val products = HashMap<String, Entry>()
    var storeFiles = 0
        private set

    /** Call once per store file with that file's items. */
    fun addStore(items: Sequence<PriceItem>) {
        storeFiles++
        val seen = HashSet<String>()
        for (item in items) {
            val entry = products[item.barcode]
            if (entry == null) {
                products[item.barcode] = Entry(item.name, item.manufacturer, item.price, item.price, 1)
            } else {
                entry.low = minOf(entry.low, item.price)
                entry.high = maxOf(entry.high, item.price)
                if (item.barcode !in seen && storeFiles > 1 && entry.stores < storeFiles) entry.stores++
            }
            seen += item.barcode
        }
    }

    val productCount: Int get() = products.size

    fun toPriceListText(generatedAt: String): String = buildString {
        append("#v1\t").append(generatedAt).append('\t').append(chainId).append('=').append(chainName).append('\n')
        for ((barcode, e) in products) {
            append(barcode).append('\t').append(e.name).append('\t').append(e.manufacturer).append('\t')
            append(chainId).append('=')
            append(String.format(java.util.Locale.US, "%.2f~%.2f~%d", e.low, e.high, e.stores))
            append('\n')
        }
    }
}
