package com.adibend.barcodeprice.ui.compare

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.adibend.barcodeprice.data.Barcodes
import com.adibend.barcodeprice.data.PriceData
import com.adibend.barcodeprice.data.PriceRepository
import com.adibend.barcodeprice.data.ProductPrices
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface LookupResult {
    data object None : LookupResult
    data class Found(val product: ProductPrices) : LookupResult
    data class NotFound(val barcode: String) : LookupResult
    data class Invalid(val input: String) : LookupResult
}

data class CompareUiState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val dataDate: String = "",
    val productCount: Int = 0,
    val chainCount: Int = 0,
    val result: LookupResult = LookupResult.None,
    val message: String? = null,
)

@HiltViewModel
class CompareViewModel @Inject constructor(
    private val repository: PriceRepository,
) : ViewModel() {

    private var data: PriceData = PriceData.EMPTY
    private var pendingLookup: String? = null
    private val _uiState = MutableStateFlow(CompareUiState())
    val uiState: StateFlow<CompareUiState> = _uiState.asStateFlow()

    init {
        viewModelScope.launch {
            use(repository.load())
            _uiState.update { it.copy(loading = false) }
            pendingLookup?.let { lookup(it) }
            pendingLookup = null
        }
    }

    fun lookup(rawBarcode: String) {
        if (_uiState.value.loading) {
            // Prices are still loading (e.g. a barcode passed in when the app opens).
            pendingLookup = rawBarcode
            return
        }
        val input = rawBarcode.trim()
        val result = when {
            Barcodes.normalize(input) == null -> LookupResult.Invalid(input)
            else -> data.lookup(input)?.let { LookupResult.Found(it) } ?: LookupResult.NotFound(input)
        }
        _uiState.update { it.copy(result = result, message = null) }
    }

    fun refresh() {
        if (_uiState.value.refreshing) return
        _uiState.update { it.copy(refreshing = true, message = null) }
        viewModelScope.launch {
            val message = runCatching { repository.refresh() }.fold(
                onSuccess = { fresh ->
                    use(fresh)
                    "Prices updated"
                },
                onFailure = { "Couldn't download new prices (${it.message ?: "network error"})" },
            )
            _uiState.update { it.copy(refreshing = false, message = message) }
        }
    }

    fun onScanError(reason: String) {
        _uiState.update { it.copy(message = "Scanner problem: $reason") }
    }

    fun messageShown() {
        _uiState.update { it.copy(message = null) }
    }

    private fun use(newData: PriceData) {
        data = newData
        _uiState.update {
            it.copy(
                dataDate = newData.generatedAt.take(10),
                productCount = newData.productCount,
                chainCount = newData.chains.size,
            )
        }
    }
}
