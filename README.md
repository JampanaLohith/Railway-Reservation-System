# RailReserve — Railway Reservation System

A full-stack Railway Reservation System built with **Node.js** (zero external runtime dependencies) and a responsive **HTML5 / CSS3 / ES Modules** web interface.

## Features

- **Train Search & Live Seat Availability**: Filter trains by origin, destination, and journey date (with operating-day validation and live seat counts per travel class: `1A`, `2A`, `3A`, `SL`, `EC`, `CC`).
- **Multi-Passenger Ticket Booking**: Reserve up to 6 passengers per PNR with automatic coach & berth allocation (`LB`, `MB`, `UB`, `SL`, `SU`, `WS`, `MS`, `AS`).
- **10-Digit PNR Status Lookup**: Instant reservation lookup by PNR number.
- **Ticket Cancellation**: Cancel confirmed bookings and automatically release seats back into inventory.
- **Persistent JSON Storage**: Atomic file-backed persistence for bookings in `data/bookings.json`.

## Project Structure

```text
railway-reservation-system/
├── data/
│   └── trains.json          # Seed train schedules, routes, classes, and fares
├── public/
│   ├── index.html           # Semantic HTML5 UI
│   ├── styles.css           # Responsive styling
│   └── app.js               # Frontend ES module client
├── src/
│   ├── server.js            # HTTP server & REST API
│   └── store.js             # ReservationStore & domain validation
├── tests/
│   └── api.test.js          # Integration tests using node:test
└── package.json
```

## Getting Started

Requires **Node.js 20+**.

```bash
# Start the server
npm start
```

Open `http://localhost:3000` in your browser.

### Run Tests

```bash
npm test
```

## REST API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check |
| `GET` | `/api/stations` | List all stations |
| `GET` | `/api/trains?from=&to=&date=` | Search trains with available seats |
| `GET` | `/api/bookings` | List all reservations |
| `POST` | `/api/bookings` | Create a new reservation |
| `GET` | `/api/bookings/:pnr` | Get booking details by 10-digit PNR |
| `POST` | `/api/bookings/:pnr/cancel` | Cancel a confirmed reservation |
