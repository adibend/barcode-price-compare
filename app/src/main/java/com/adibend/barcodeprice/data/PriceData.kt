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
