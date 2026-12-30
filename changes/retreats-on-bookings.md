---
bump: minor
title: Retreats on the bookings calendar
public: A retreat shows on the bookings calendar, with who comes for it, who else is there and whether it has the whole place.
---
Admin › Bookings shows each retreat ahead as a chip and a row on top of the calendar. One with the whole place shades its
nights in every room and closes them to new requests (`year_items.whole_place`, or a calendar event that closes its days, as
before). Its window adds people, says who else is booked, and changes its dates, people, price and notes, with Undo. Room
matching gives nobody else a bed on those nights by itself. Run `20270502900000_protopia_whole_place.sql` first.
