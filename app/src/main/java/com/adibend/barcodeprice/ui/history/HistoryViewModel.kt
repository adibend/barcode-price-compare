package com.adibend.barcodeprice.ui.history

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.adibend.barcodeprice.data.history.HistoryRepository
import com.adibend.barcodeprice.data.history.ScanHistoryEntry
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class HistoryViewModel @Inject constructor(
    private val history: HistoryRepository,
) : ViewModel() {

    val entries: StateFlow<List<ScanHistoryEntry>> = history.recent
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    fun delete(barcode: String) {
        viewModelScope.launch { history.delete(barcode) }
    }

    fun clear() {
        viewModelScope.launch { history.clear() }
    }
}
