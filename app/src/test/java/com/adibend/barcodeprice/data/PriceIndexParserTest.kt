package com.adibend.barcodeprice.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.zip.GZIPOutputStream

const val SAMPLE = "#v1\t2026-12-15T05:00:00+00:00\tshufersal=Shufersal|rami_levy=Rami Levy|yohananof=Yohananof\n" +
    "7290000066318\tMilk 3% 1L\tTnuva\trami_levy=6.50~6.90~4;shufersal=7.10~7.40~6;yohananof=6.80~6.80~2\n" +
    "12345678905\tImported cereal\t---\tshufersal=21.90~21.90~1\n"

fun gzip(text: String): ByteArray = ByteArrayOutputStream().also { out ->
    GZIPOutputStream(out).use { it.write(text.toByteArray(Charsets.UTF_8)) }
}.toByteArray()

class PriceIndexParserTest {

    private val data = PriceIndexParser.parseGzip(ByteArrayInputStream(gzip(SAMPLE)))

    @Test
    fun readsHeader() {
        assertEquals("2026-12-15T05:00:00+00:00", data.generatedAt)
        assertEquals(3, data.chains.size)
        assertEquals(2, data.productCount)
    }

    @Test
    fun lookupSortsChainsCheapestFirst() {
        val milk = data.lookup("7290000066318")!!
        assertEquals("Milk 3% 1L", milk.name)
        assertEquals("Tnuva", milk.manufacturer)
        assertEquals(listOf("Rami Levy", "Yohananof", "Shufersal"), milk.prices.map { it.chainName })
        assertEquals(6.50, milk.cheapest!!.lowest, 0.001)
        assertEquals(6.90, milk.prices.first().highest, 0.001)
        assertEquals(4, milk.prices.first().storesSampled)
        assertEquals(0.60, milk.maxSaving, 0.001)
    }

    @Test
    fun upcAndEanFormsOfTheSameCodeMatch() {
        assertEquals("Imported cereal", data.lookup("012345678905")!!.name)
        assertEquals("Imported cereal", data.lookup("0012345678905")!!.name)
        assertEquals(0.0, data.lookup("12345678905")!!.maxSaving, 0.001)
        assertEquals("", data.lookup("12345678905")!!.manufacturer)
    }

    @Test
    fun unknownOrInvalidBarcodesReturnNull() {
        assertNull(data.lookup("7290000000001"))
        assertNull(data.lookup("12"))
    }

    @Test
    fun readsPlainAndGzippedFilesAlike() {
        val plain = PriceIndexParser.parseAny(ByteArrayInputStream(SAMPLE.toByteArray()))
        val zipped = PriceIndexParser.parseAny(ByteArrayInputStream(gzip(SAMPLE)))
        assertEquals(2, plain.productCount)
        assertEquals(2, zipped.productCount)
    }

    @Test
    fun mergingAddsAChainsPricesToExistingProducts() {
        val victory = PriceIndexParser.parse(
            ("#v1\t2026-12-15\tvictory=ויקטורי Victory\n" +
                "7290000066318\tבמבה\t\tvictory=6.20~6.40~3\n" +
                "7290000099999\tOnly at Victory\t\tvictory=10.00~10.00~1\n").reader().buffered()
        )
        val merged = data.mergedWith(victory)
        assertEquals(4, merged.chains.size)
        assertEquals(3, merged.productCount)
        val milk = merged.lookup("7290000066318")!!
        assertEquals("Milk 3% 1L", milk.name)
        assertEquals(4, milk.prices.size)
        assertEquals("ויקטורי Victory", milk.cheapest!!.chainName)
        assertEquals("Only at Victory", merged.lookup("7290000099999")!!.name)
    }

    @Test
    fun chainNamesFollowTheAppLanguage() {
        assertEquals("שופרסל", ChainNames.display("שופרסל Shufersal", hebrew = true))
        assertEquals("Shufersal", ChainNames.display("שופרסל Shufersal", hebrew = false))
        assertEquals("Shufersal", ChainNames.display("Shufersal", hebrew = true))
    }

    @Test(expected = PriceIndexParser.FormatException::class)
    fun rejectsUnknownFormat() {
        PriceIndexParser.parseGzip(ByteArrayInputStream(gzip("hello\n")))
    }
}
