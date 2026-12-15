package com.adibend.barcodeprice.data.victory

import com.adibend.barcodeprice.data.PriceIndexParser
import org.junit.Assert.assertEquals
import org.junit.Test
import org.kxml2.io.KXmlParser
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.zip.GZIPOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

private const val STORE_XML = """<?xml version="1.0" encoding="utf-8"?>
<Prices><ChainId>7290696200003</ChainId><Products>
 <Product><ItemCode>7290000066318</ItemCode><ItemType>1</ItemType>
  <ItemName>במבה 80 גרם</ItemName><ManufactureName>אסם</ManufactureName><ItemPrice>3.70</ItemPrice></Product>
 <Product><ItemCode>2000123</ItemCode><ItemType>0</ItemType>
  <ItemName>עגבניות</ItemName><ItemPrice>9.90</ItemPrice></Product>
 <Product><ItemCode>0012345678905</ItemCode><ItemType>1</ItemType>
  <ItemName>Cereal</ItemName><ItemPrice>21.90</ItemPrice></Product>
</Products></Prices>"""

class PriceXmlReaderTest {

    private fun read(bytes: ByteArray): List<PriceItem> {
        val items = ArrayList<PriceItem>()
        PriceXmlReader.read(KXmlParser(), ByteArrayInputStream(bytes)) { items += it }
        return items
    }

    @Test
    fun readsProductsAndSkipsInternalCodes() {
        val items = read(STORE_XML.toByteArray())
        assertEquals(listOf("7290000066318", "12345678905"), items.map { it.barcode })
        assertEquals("אסם", items[0].manufacturer)
        assertEquals(3.70, items[0].price, 0.001)
    }

    @Test
    fun readsGzipZipAndUtf16() {
        val gz = ByteArrayOutputStream().also { o -> GZIPOutputStream(o).use { it.write(STORE_XML.toByteArray()) } }
        val zip = ByteArrayOutputStream().also { o ->
            ZipOutputStream(o).use { it.putNextEntry(ZipEntry("p.xml")); it.write(STORE_XML.toByteArray()) }
        }
        val utf16 = STORE_XML.replace("utf-8", "utf-16").toByteArray(Charsets.UTF_16)
        assertEquals(2, read(gz.toByteArray()).size)
        assertEquals(2, read(zip.toByteArray()).size)
        assertEquals(2, read(utf16).size)
    }

    @Test
    fun collectorBuildsAPriceListTheAppCanRead() {
        val collector = ChainPriceCollector("victory", "ויקטורי Victory")
        collector.addStore(read(STORE_XML.toByteArray()).asSequence())
        collector.addStore(read(STORE_XML.replace("3.70", "3.50").toByteArray()).asSequence())
        val data = PriceIndexParser.parse(collector.toPriceListText("2026-12-15T19:00:00Z").reader().buffered())
        val bamba = data.lookup("7290000066318")!!
        val victory = bamba.prices.single()
        assertEquals("ויקטורי Victory", victory.chainName)
        assertEquals(3.50, victory.lowest, 0.001)
        assertEquals(3.70, victory.highest, 0.001)
        assertEquals(2, victory.storesSampled)
    }
}
