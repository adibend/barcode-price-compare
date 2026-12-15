package com.adibend.barcodeprice.ui.compare

import com.adibend.barcodeprice.data.PriceData
import com.adibend.barcodeprice.data.PriceIndexParser
import com.adibend.barcodeprice.data.PriceRepository
import com.adibend.barcodeprice.data.RefreshOutcome
import com.adibend.barcodeprice.data.history.HistoryRepository
import com.adibend.barcodeprice.data.history.ScanHistoryEntry
import kotlinx.coroutines.flow.MutableStateFlow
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
    private val history = FakeHistory()

    @Test
    fun foundProductsAreSavedToHistory() = runTest {
        val viewModel = CompareViewModel(FakeRepository(sample), history)
        viewModel.lookup("7290000066318")
        viewModel.lookup("7290000000001")
        val saved = history.recent.value.single()
        assertEquals("Milk 3% 1L", saved.name)
        assertEquals("Rami Levy", saved.cheapestChain)
        assertEquals(6.50, saved.cheapestPrice, 0.001)
        assertEquals(3, saved.chainCount)
    }

    @Test
    fun refreshReportsWhenVictoryCouldNotBeReached() = runTest {
        val repo = object : PriceRepository {
            override suspend fun load() = sample
            override suspend fun refresh() = RefreshOutcome(sample, mainListUpdated = true, victoryUpdated = false)
        }
        val viewModel = CompareViewModel(repo, history)
        viewModel.refresh()
        assertEquals(UiMessage.UpdatedWithoutVictory, viewModel.uiState.value.message)
    }

    @Test
    fun loadsPriceListOnStart() = runTest {
        val viewModel = CompareViewModel(FakeRepository(sample), history)
        val state = viewModel.uiState.value
        assertFalse(state.loading)
        assertEquals(2, state.productCount)
        assertEquals(3, state.chainCount)
        assertEquals("2026-12-15", state.dataDate)
    }

    @Test
    fun lookupFindsProduct() = runTest {
        val viewModel = CompareViewModel(FakeRepository(sample), history)
        viewModel.lookup(" 7290000066318 ")
        val result = viewModel.uiState.value.result as LookupResult.Found
        assertEquals("Rami Levy", result.product.cheapest!!.chainName)
    }

    @Test
    fun lookupReportsMissingAndInvalidCodes() = runTest {
        val viewModel = CompareViewModel(FakeRepository(sample), history)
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
            override suspend fun refresh() = RefreshOutcome(gate.await(), true, true)
        }, history)
        viewModel.lookup("7290000066318")
        assertTrue(viewModel.uiState.value.result is LookupResult.None)
        gate.complete(sample)
        assertTrue(viewModel.uiState.value.result is LookupResult.Found)
    }

    @Test
    fun refreshReplacesData() = runTest {
        val viewModel = CompareViewModel(FakeRepository(PriceData.EMPTY, refreshed = sample), history)
        assertEquals(0, viewModel.uiState.value.productCount)
        viewModel.refresh()
        assertEquals(2, viewModel.uiState.value.productCount)
        assertEquals(UiMessage.Updated, viewModel.uiState.value.message)
        assertFalse(viewModel.uiState.value.refreshing)
    }

    @Test
    fun refreshFailureKeepsOldDataAndShowsMessage() = runTest {
        val viewModel = CompareViewModel(FakeRepository(sample, refreshed = null), history)
        viewModel.refresh()
        assertEquals(2, viewModel.uiState.value.productCount)
        assertTrue(viewModel.uiState.value.message is UiMessage.RefreshFailed)
    }
}

private class FakeRepository(
    private val initial: PriceData,
    private val refreshed: PriceData? = initial,
) : PriceRepository {
    override suspend fun load() = initial
    override suspend fun refresh() =
        RefreshOutcome(refreshed ?: throw IOException("offline"), mainListUpdated = true, victoryUpdated = true)
}

class FakeHistory : HistoryRepository {
    override val recent = MutableStateFlow<List<ScanHistoryEntry>>(emptyList())
    override suspend fun record(entry: ScanHistoryEntry) {
        recent.value = listOf(entry) + recent.value.filter { it.barcode != entry.barcode }
    }
    override suspend fun delete(barcode: String) {
        recent.value = recent.value.filter { it.barcode != barcode }
    }
    override suspend fun clear() {
        recent.value = emptyList()
    }
}
