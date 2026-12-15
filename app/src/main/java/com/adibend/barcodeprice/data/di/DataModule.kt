package com.adibend.barcodeprice.data.di

import android.content.Context
import androidx.room.Room
import com.adibend.barcodeprice.data.DefaultPriceRepository
import com.adibend.barcodeprice.data.PriceRepository
import com.adibend.barcodeprice.data.history.AppDatabase
import com.adibend.barcodeprice.data.history.DefaultHistoryRepository
import com.adibend.barcodeprice.data.history.HistoryRepository
import com.adibend.barcodeprice.data.history.ScanHistoryDao
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
interface DataModule {
    @Binds
    fun bindsPriceRepository(repository: DefaultPriceRepository): PriceRepository

    @Binds
    fun bindsHistoryRepository(repository: DefaultHistoryRepository): HistoryRepository
}

@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {
    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): AppDatabase =
        Room.databaseBuilder(context, AppDatabase::class.java, "price-check.db").build()

    @Provides
    fun provideScanHistoryDao(database: AppDatabase): ScanHistoryDao = database.scanHistoryDao()
}
