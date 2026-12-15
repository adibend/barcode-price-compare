package com.adibend.barcodeprice.ui.compare

import android.content.res.Configuration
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
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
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
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.adibend.barcodeprice.R
import com.adibend.barcodeprice.data.ChainNames
import com.adibend.barcodeprice.data.ChainPrice
import com.adibend.barcodeprice.data.ProductPrices
import com.adibend.barcodeprice.settings.AppLanguage
import com.adibend.barcodeprice.ui.theme.MyApplicationTheme
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import java.util.Locale

@Composable
fun CompareScreen(
    viewModel: CompareViewModel,
    language: AppLanguage,
    onLanguageChange: (AppLanguage) -> Unit,
    onOpenHistory: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    CompareScreen(
        state = state,
        language = language,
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
        onOpenHistory = onOpenHistory,
        onLanguageChange = onLanguageChange,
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
    language: AppLanguage = AppLanguage.SYSTEM,
    onOpenHistory: () -> Unit = {},
    onLanguageChange: (AppLanguage) -> Unit = {},
) {
    val snackbar = remember { SnackbarHostState() }
    val messageText = state.message?.let { messageText(it) }
    LaunchedEffect(state.message) {
        messageText?.let {
            snackbar.showSnackbar(it)
            onMessageShown()
        }
    }
    var typed by rememberSaveable { mutableStateOf("") }
    var choosingLanguage by rememberSaveable { mutableStateOf(false) }
    val hebrew = isHebrew(LocalConfiguration.current)

    if (choosingLanguage) {
        LanguageDialog(
            current = language,
            onChoose = {
                choosingLanguage = false
                if (it != language) onLanguageChange(it)
            },
            onDismiss = { choosingLanguage = false },
        )
    }

    Scaffold(modifier = modifier, snackbarHost = { SnackbarHost(snackbar) }) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    stringResource(R.string.title),
                    style = MaterialTheme.typography.headlineSmall,
                    modifier = Modifier.weight(1f),
                )
                TextButton(onClick = onOpenHistory) { Text(stringResource(R.string.history)) }
                TextButton(onClick = { choosingLanguage = true }) { Text(stringResource(R.string.language)) }
            }
            DataStatus(state, onRefresh)

            Button(
                onClick = onScan,
                enabled = !state.loading,
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) { Text(stringResource(R.string.scan)) }

            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = typed,
                    onValueChange = { typed = it.filter(Char::isDigit) },
                    label = { Text(stringResource(R.string.type_barcode)) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Number,
                        imeAction = ImeAction.Search,
                    ),
                    keyboardActions = KeyboardActions(onSearch = { onLookup(typed) }),
                    modifier = Modifier.weight(1f).testTag("barcodeInput"),
                )
                TextButton(onClick = { onLookup(typed) }, enabled = typed.isNotEmpty()) {
                    Text(stringResource(R.string.search))
                }
            }

            when (val result = state.result) {
                LookupResult.None -> Unit
                is LookupResult.Invalid -> Hint(stringResource(R.string.invalid_barcode, result.input))
                is LookupResult.NotFound -> Hint(stringResource(R.string.not_found, result.barcode))
                is LookupResult.Found -> ProductResult(result.product, hebrew)
            }
        }
    }
}

@Composable
private fun messageText(message: UiMessage): String = when (message) {
    UiMessage.Updated -> stringResource(R.string.msg_updated)
    UiMessage.UpdatedWithoutVictory -> stringResource(R.string.msg_updated_without_victory)
    UiMessage.OnlyVictoryUpdated -> stringResource(R.string.msg_only_victory)
    is UiMessage.RefreshFailed -> stringResource(R.string.msg_failed, message.reason)
    is UiMessage.ScanFailed -> stringResource(R.string.msg_scan_error, message.reason)
}

@Composable
private fun LanguageDialog(
    current: AppLanguage,
    onChoose: (AppLanguage) -> Unit,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.language)) },
        text = {
            Column {
                AppLanguage.entries.forEach { option ->
                    val label = when (option) {
                        AppLanguage.SYSTEM -> stringResource(R.string.language_system)
                        AppLanguage.HEBREW -> stringResource(R.string.language_hebrew)
                        AppLanguage.ENGLISH -> stringResource(R.string.language_english)
                    }
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .selectable(
                                selected = option == current,
                                role = Role.RadioButton,
                                onClick = { onChoose(option) },
                            )
                            .padding(vertical = 4.dp),
                    ) {
                        RadioButton(selected = option == current, onClick = null)
                        Text(label, modifier = Modifier.padding(start = 12.dp))
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

@Composable
private fun DataStatus(state: CompareUiState, onRefresh: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        val text = when {
            state.loading -> stringResource(R.string.loading)
            state.productCount == 0 -> stringResource(R.string.no_data)
            else -> stringResource(R.string.data_status, state.productCount, state.chainCount, state.dataDate)
        }
        Text(text, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
        if (state.refreshing) {
            CircularProgressIndicator(modifier = Modifier.size(24.dp))
        } else {
            OutlinedButton(onClick = onRefresh, enabled = !state.loading) {
                Text(stringResource(R.string.refresh))
            }
        }
    }
}

@Composable
private fun Hint(text: String) {
    Text(text, style = MaterialTheme.typography.bodyLarge)
}

@Composable
private fun ProductResult(product: ProductPrices, hebrew: Boolean) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            product.name.ifBlank { product.barcode },
            style = MaterialTheme.typography.titleLarge,
        )
        val subtitle = listOf(product.manufacturer, product.barcode).filter { it.isNotBlank() }
        Text(subtitle.joinToString(" · "), style = MaterialTheme.typography.bodySmall)
        val cheapest = product.cheapest
        if (product.maxSaving >= 0.01 && cheapest != null) {
            Text(
                stringResource(
                    R.string.save_up_to,
                    money(product.maxSaving),
                    ChainNames.display(cheapest.chainName, hebrew),
                ),
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.primary,
            )
        }
        Spacer(Modifier.height(4.dp))
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(product.prices, key = { it.chainId }) { price ->
                ChainRow(price, isCheapest = price == cheapest && product.prices.size > 1, hebrew = hebrew)
            }
        }
    }
}

@Composable
private fun ChainRow(price: ChainPrice, isCheapest: Boolean, hebrew: Boolean) {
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
                Text(ChainNames.display(price.chainName, hebrew), style = MaterialTheme.typography.titleMedium)
                val stores = pluralStringResource(R.plurals.stores_checked, price.storesSampled, price.storesSampled)
                Text(
                    if (isCheapest) stringResource(R.string.cheapest) + " · " + stores else stores,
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
                    Text(stringResource(R.string.up_to, money(price.highest)), style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

internal fun money(value: Double) = String.format(Locale.US, "%.2f", value)

internal fun isHebrew(configuration: Configuration): Boolean {
    val language = configuration.locales[0]?.language
    return language == "iw" || language == "he"
}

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
                            ChainPrice("a", "רשת א Chain A", 6.5, 6.9, 4),
                            ChainPrice("b", "רשת ב Chain B", 7.1, 7.1, 6),
                        ),
                    )
                ),
            ),
            onScan = {}, onLookup = {}, onRefresh = {}, onMessageShown = {},
        )
    }
}
