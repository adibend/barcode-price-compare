package com.adibend.barcodeprice.ui.compare

import com.adibend.barcodeprice.data.PriceData
import com.adibend.barcodeprice.data.PriceIndexParser
import com.adibend.barcodeprice.data.PriceRepository
import com.adibend.barcodeprice.data.SAMPLE
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class CompareViewModelTest {

    @Before
    fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun tearDown() = Dispatchers.resetMain()

    private val sample = PriceIndexParser.parse(SAMPLE.reader().buffered())

    @Test
    fun loadsPriceListOnStart() = runTest {
        val viewModel = CompareViewModel(FakeRepository(sample))
        val state = viewModel.uiState.value
        assertFalse(state.loading)
        assertEquals(2, state.productCount)
        assertEquals(3, state.chainCount)
        assertEquals("2026-12-15", state.dataDate)
    }

    @Test
    fun lookupFindsProduct() = runTest {
        val viewModel = CompareViewModel(FakeRepository(sample))
        viewModel.lookup(" 7290000066318 ")
        val result = viewModel.uiState.value.result as LookupResult.Found
        assertEquals("Rami Levy", result.product.cheapest!!.chainName)
    }

    @Test
    fun lookupReportsMissingAndInvalidCodes() = runTest {
        val viewModel = CompareViewModel(FakeRepository(sample))
        viewModel.lookup("7290000000001")
        assertTrue(viewModel.uiState.value.result is LookupResult.NotFound)
        viewModel.lookup("abc")
        assertTrue(viewModel.uiState.value.result is LookupResult.Invalid)
    }

    @Test
    fun lookupWaitsForPricesToLoad() = runTest {
        val gate = kotlinx.coroutines.CompletableDeferred<PriceData>()
        val viewModel = CompareViewModel(object : PriceRepository {
            override suspend fun load() = gate.await()
            override suspend fun refresh() = gate.await()
        })
        viewModel.lookup("7290000066318")
        assertTrue(viewModel.uiState.value.result is LookupResult.None)
        gate.complete(sample)
        assertTrue(viewModel.uiState.value.result is LookupResult.Found)
    }

    @Test
    fun refreshReplacesData() = runTest {
        val viewModel = CompareViewModel(FakeRepository(PriceData.EMPTY, refreshed = sample))
        assertEquals(0, viewModel.uiState.value.productCount)
        viewModel.refresh()
        assertEquals(2, viewModel.uiState.value.productCount)
        assertEquals("Prices updated", viewModel.uiState.value.message)
        assertFalse(viewModel.uiState.value.refreshing)
    }

    @Test
    fun refreshFailureKeepsOldDataAndShowsMessage() = runTest {
        val viewModel = CompareViewModel(FakeRepository(sample, refreshed = null))
        viewModel.refresh()
        assertEquals(2, viewModel.uiState.value.productCount)
        assertTrue(viewModel.uiState.value.message!!.startsWith("Couldn't download"))
    }
}

private class FakeRepository(
    private val initial: PriceData,
    private val refreshed: PriceData? = initial,
) : PriceRepository {
    override suspend fun load() = initial
    override suspend fun refresh() = refreshed ?: throw IOException("offline")
}
