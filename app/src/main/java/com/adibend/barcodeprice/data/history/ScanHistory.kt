package com.adibend.barcodeprice.data.history

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow
import javax.inject.Inject

/** A product you looked up, with its best price at the time. */
@Entity(tableName = "scan_history")
data class ScanHistoryEntry(
    @PrimaryKey val barcode: String,
    val name: String,
    val cheapestChain: String,
    val cheapestPrice: Double,
    val chainCount: Int,
    val scannedAt: Long,
)

@Dao
interface ScanHistoryDao {
    @Query("SELECT * FROM scan_history ORDER BY scannedAt DESC LIMIT 200")
    fun observeRecent(): Flow<List<ScanHistoryEntry>>

    @Upsert
    suspend fun upsert(entry: ScanHistoryEntry)

    @Query("DELETE FROM scan_history WHERE barcode = :barcode")
    suspend fun delete(barcode: String)

    @Query("DELETE FROM scan_history")
    suspend fun clear()
}

@Database(entities = [ScanHistoryEntry::class], version = 1)
abstract class AppDatabase : RoomDatabase() {
    abstract fun scanHistoryDao(): ScanHistoryDao
}

interface HistoryRepository {
    val recent: Flow<List<ScanHistoryEntry>>
    suspend fun record(entry: ScanHistoryEntry)
    suspend fun delete(barcode: String)
    suspend fun clear()
}

class DefaultHistoryRepository @Inject constructor(
    private val dao: ScanHistoryDao,
) : HistoryRepository {
    override val recent = dao.observeRecent()
    override suspend fun record(entry: ScanHistoryEntry) = dao.upsert(entry)
    override suspend fun delete(barcode: String) = dao.delete(barcode)
    override suspend fun clear() = dao.clear()
}
