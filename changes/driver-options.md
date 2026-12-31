---
bump: patch
title: Several prices for one trip
public:
  - A trip in Shopping, Driver can hold several prices, such as one way, there and back, or with more people. When a return costs less than two single trips, it says how much.
---
`driver_prices.option`; migration `20270508900000_protopia_driver_options.sql`, before the code. `Driver.tsx` groups the rows by trip.
