package com.adibend.barcodeprice.data

import java.io.BufferedInputStream
import java.io.BufferedReader
import java.io.InputStream
import java.util.zip.GZIPInputStream

/**
 * Reads the gzipped, tab-separated price list:
 *
 *     #v1<TAB>generated_at<TAB>chain_id=Name|chain_id=Name
 *     barcode<TAB>name<TAB>manufacturer<TAB>chain_id=low~high~stores;...
 *
 * Rows are kept as raw text and only split when looked up, which keeps
 * loading fast and memory low on a phone.
 */
object PriceIndexParser {

    class FormatException(message: String) : Exception(message)

    fun parseGzip(input: InputStream): PriceData =
        GZIPInputStream(input).bufferedReader(Charsets.UTF_8).use(::parse)

    /**
     * Reads the list whether or not it is gzipped. The Android build unzips
     * `.gz` files in assets, so the copy inside the APK is plain text.
     */
    fun parseAny(input: InputStream): PriceData {
        val buffered = BufferedInputStream(input)
        buffered.mark(2)
        val isGzip = buffered.read() == 0x1f && buffered.read() == 0x8b
        buffered.reset()
        return if (isGzip) parseGzip(buffered) else buffered.bufferedReader(Charsets.UTF_8).use(::parse)
    }

    fun parse(reader: BufferedReader): PriceData {
        val header = reader.readLine() ?: throw FormatException("Empty price file")
        val headerParts = header.split('\t')
        if (headerParts.firstOrNull() != "#v1") throw FormatException("Unknown price file version")
        val generatedAt = headerParts.getOrElse(1) { "" }
        val chains = headerParts.getOrElse(2) { "" }
            .split('|')
            .filter { it.contains('=') }
            .associate { it.substringBefore('=') to it.substringAfter('=') }

        val rows = HashMap<String, String>()
        reader.forEachLine { line ->
            val tab = line.indexOf('\t')
            if (tab > 0) rows[line.substring(0, tab)] = line.substring(tab + 1)
        }
        return PriceData(generatedAt, chains, rows)
    }

    /** [row] is everything after the barcode and its tab. */
    fun parseRow(barcode: String, row: String, chains: Map<String, String>): ProductPrices {
        val parts = row.split('\t')
        val prices = parts.getOrElse(2) { "" }
            .split(';')
            .mapNotNull { entry -> parseChainPrice(entry, chains) }
            .sortedBy { it.lowest }
        return ProductPrices(
            barcode = barcode,
            name = parts.getOrElse(0) { "" },
            // Some chains write "---" or "לא ידוע" (unknown) when there is no maker.
            manufacturer = parts.getOrElse(1) { "" }
                .takeUnless { it.all { c -> c == '-' || c.isWhitespace() } || it == "לא ידוע" }
                .orEmpty(),
            prices = prices,
        )
    }

    private fun parseChainPrice(entry: String, chains: Map<String, String>): ChainPrice? {
        val chainId = entry.substringBefore('=', missingDelimiterValue = "")
        if (chainId.isEmpty()) return null
        val values = entry.substringAfter('=').split('~')
        val low = values.getOrNull(0)?.toDoubleOrNull() ?: return null
        return ChainPrice(
            chainId = chainId,
            chainName = chains[chainId] ?: chainId,
            lowest = low,
            highest = values.getOrNull(1)?.toDoubleOrNull() ?: low,
            storesSampled = values.getOrNull(2)?.toIntOrNull() ?: 1,
        )
    }
}
