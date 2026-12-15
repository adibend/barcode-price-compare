package com.adibend.barcodeprice.data.di

import com.adibend.barcodeprice.data.DefaultPriceRepository
import com.adibend.barcodeprice.data.PriceRepository
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent

@Module
@InstallIn(SingletonComponent::class)
interface DataModule {
    @Binds
    fun bindsPriceRepository(repository: DefaultPriceRepository): PriceRepository
}
