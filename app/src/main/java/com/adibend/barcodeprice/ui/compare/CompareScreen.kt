package com.adibend.barcodeprice.ui.compare

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.adibend.barcodeprice.data.ChainPrice
import com.adibend.barcodeprice.data.ProductPrices
import com.adibend.barcodeprice.ui.theme.MyApplicationTheme
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import java.util.Locale

@Composable
fun CompareScreen(
    modifier: Modifier = Modifier,
    initialBarcode: String? = null,
    viewModel: CompareViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    LaunchedEffect(initialBarcode) { initialBarcode?.let(viewModel::lookup) }
    CompareScreen(
        state = state,
        onScan = {
            val options = GmsBarcodeScannerOptions.Builder()
                .setBarcodeFormats(
                    Barcode.FORMAT_EAN_13,
                    Barcode.FORMAT_EAN_8,
                    Barcode.FORMAT_UPC_A,
                    Barcode.FORMAT_UPC_E,
                )
                .enableAutoZoom()
                .build()
            GmsBarcodeScanning.getClient(context, options).startScan()
                .addOnSuccessListener { barcode -> barcode.rawValue?.let(viewModel::lookup) }
                .addOnFailureListener { viewModel.onScanError(it.message ?: "unknown error") }
        },
        onLookup = viewModel::lookup,
        onRefresh = viewModel::refresh,
        onMessageShown = viewModel::messageShown,
        modifier = modifier,
    )
}

@Composable
internal fun CompareScreen(
    state: CompareUiState,
    onScan: () -> Unit,
    onLookup: (String) -> Unit,
    onRefresh: () -> Unit,
    onMessageShown: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(state.message) {
        state.message?.let {
            snackbar.showSnackbar(it)
            onMessageShown()
        }
    }
    var typed by rememberSaveable { mutableStateOf("") }

    Scaffold(modifier = modifier, snackbarHost = { SnackbarHost(snackbar) }) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Supermarket price check", style = MaterialTheme.typography.headlineSmall)
            DataStatus(state, onRefresh)

            Button(
                onClick = onScan,
                enabled = !state.loading,
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) { Text("Scan a barcode") }

            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = typed,
                    onValueChange = { typed = it.filter(Char::isDigit) },
                    label = { Text("Or type the barcode") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Number,
                        imeAction = ImeAction.Search,
                    ),
                    keyboardActions = KeyboardActions(onSearch = { onLookup(typed) }),
                    modifier = Modifier.weight(1f).testTag("barcodeInput"),
                )
                TextButton(onClick = { onLookup(typed) }, enabled = typed.isNotEmpty()) {
                    Text("Search")
                }
            }

            when (val result = state.result) {
                LookupResult.None -> Unit
                is LookupResult.Invalid -> Hint("\"${result.input}\" doesn't look like a product barcode.")
                is LookupResult.NotFound -> Hint(
                    "No prices found for ${result.barcode}. It may be a store brand, " +
                        "or the chains we track don't sell it."
                )
                is LookupResult.Found -> ProductResult(result.product)
            }
        }
    }
}

@Composable
private fun DataStatus(state: CompareUiState, onRefresh: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        val text = when {
            state.loading -> "Loading prices…"
            state.productCount == 0 -> "No price list yet. Tap Refresh to download it."
            else -> "${state.productCount} products from ${state.chainCount} chains, updated ${state.dataDate}"
        }
        Text(text, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
        if (state.refreshing) {
            CircularProgressIndicator(modifier = Modifier.size(24.dp))
        } else {
            OutlinedButton(onClick = onRefresh, enabled = !state.loading) { Text("Refresh") }
        }
    }
}

@Composable
private fun Hint(text: String) {
    Text(text, style = MaterialTheme.typography.bodyLarge)
}

@Composable
private fun ProductResult(product: ProductPrices) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            product.name.ifBlank { product.barcode },
            style = MaterialTheme.typography.titleLarge,
        )
        val subtitle = listOf(product.manufacturer, product.barcode).filter { it.isNotBlank() }
        Text(subtitle.joinToString(" · "), style = MaterialTheme.typography.bodySmall)
        if (product.maxSaving >= 0.01) {
            Text(
                "Save up to ₪${money(product.maxSaving)} by buying at ${product.cheapest?.chainName}",
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.primary,
            )
        }
        Spacer(Modifier.height(4.dp))
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(product.prices, key = { it.chainId }) { price ->
                ChainRow(price, isCheapest = price == product.cheapest && product.prices.size > 1)
            }
        }
    }
}

@Composable
private fun ChainRow(price: ChainPrice, isCheapest: Boolean) {
    val colors = if (isCheapest) {
        CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)
    } else {
        CardDefaults.cardColors()
    }
    Card(colors = colors, modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(price.chainName, style = MaterialTheme.typography.titleMedium)
                val stores = if (price.storesSampled == 1) "1 store" else "${price.storesSampled} stores"
                Text(
                    if (isCheapest) "Cheapest · $stores checked" else "$stores checked",
                    style = MaterialTheme.typography.bodySmall,
                )
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(
                    "₪${money(price.lowest)}",
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                )
                if (price.highest - price.lowest >= 0.01) {
                    Text("up to ₪${money(price.highest)}", style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

private fun money(value: Double) = String.format(Locale.US, "%.2f", value)

@Preview(showBackground = true)
@Composable
private fun ComparePreview() {
    MyApplicationTheme {
        CompareScreen(
            state = CompareUiState(
                loading = false,
                dataDate = "2026-12-15",
                productCount = 1,
                chainCount = 2,
                result = LookupResult.Found(
                    ProductPrices(
                        barcode = "7290000000000",
                        name = "Example product",
                        manufacturer = "Example maker",
                        prices = listOf(
                            ChainPrice("a", "Chain A", 6.5, 6.9, 4),
                            ChainPrice("b", "Chain B", 7.1, 7.1, 6),
                        ),
                    )
                ),
            ),
            onScan = {}, onLookup = {}, onRefresh = {}, onMessageShown = {},
        )
    }
}
