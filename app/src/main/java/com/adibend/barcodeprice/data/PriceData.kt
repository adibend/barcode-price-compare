package com.adibend.barcodeprice.data

/** Price of one product at one supermarket chain, across the stores sampled. */
data class ChainPrice(
    val chainId: String,
    val chainName: String,
    val lowest: Double,
    val highest: Double,
    val storesSampled: Int,
)

/** A product and its prices across chains, cheapest first. */
data class ProductPrices(
    val barcode: String,
    val name: String,
    val manufacturer: String,
    val prices: List<ChainPrice>,
) {
    val cheapest: ChainPrice? get() = prices.firstOrNull()

    /** How much you save at the cheapest chain compared with the priciest one. */
    val maxSaving: Double
        get() = if (prices.size < 2) 0.0 else prices.maxOf { it.lowest } - prices.first().lowest
}

/** The whole price list, as produced by data_pipeline/price_index.py. */
class PriceData(
    val generatedAt: String,
    val chains: Map<String, String>,
    private val rows: Map<String, String>,
) {
    val productCount: Int get() = rows.size

    fun lookup(rawBarcode: String): ProductPrices? {
        val barcode = Barcodes.normalize(rawBarcode) ?: return null
        val row = rows[barcode] ?: return null
        return PriceIndexParser.parseRow(barcode, row, chains)
    }

    companion object {
        val EMPTY = PriceData(generatedAt = "", chains = emptyMap(), rows = emptyMap())

        internal fun merge(first: PriceData, second: PriceData): PriceData {
            val rows = HashMap(first.rows)
            for ((barcode, row) in second.rows) {
                val existing = rows[barcode]
                rows[barcode] = if (existing == null) row else appendPrices(existing, row)
            }
            return PriceData(first.generatedAt, first.chains + second.chains, rows)
        }

        /** Rows are "name<TAB>maker<TAB>prices"; keep the first row's name, join the prices. */
        private fun appendPrices(existing: String, extra: String): String {
            val extraPrices = extra.split('\t').getOrElse(2) { "" }
            if (extraPrices.isEmpty()) return existing
            val parts = existing.split('\t').toMutableList()
            while (parts.size < 3) parts.add("")
            parts[2] = if (parts[2].isEmpty()) extraPrices else parts[2] + ";" + extraPrices
            return parts.joinToString("\t")
        }
    }
}

object Barcodes {
    private const val MIN_LENGTH = 7

    /** Digits only, without leading zeros, so EAN-13 and UPC-A codes match. */
    fun normalize(raw: String): String? {
        val digits = raw.filter { it.isDigit() }.trimStart('0')
        return digits.takeIf { it.length >= MIN_LENGTH }
    }
}

/** Merges a second price list (for example one chain fetched on the phone) into [this]. */
fun PriceData.mergedWith(other: PriceData): PriceData {
    if (other.productCount == 0) return this
    if (productCount == 0) return other
    return PriceData.merge(this, other)
}

/** Chain names are stored as "עברית English"; show the part for the app language. */
object ChainNames {
    fun display(name: String, hebrew: Boolean): String {
        val latinStart = name.indexOfFirst { it in 'A'..'Z' || it in 'a'..'z' }
        if (latinStart <= 0) return name
        val hebrewPart = name.substring(0, latinStart).trim()
        val englishPart = name.substring(latinStart).trim()
        return if (hebrew) hebrewPart.ifEmpty { englishPart } else englishPart
    }
}
