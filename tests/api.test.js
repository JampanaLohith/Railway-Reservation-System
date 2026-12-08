import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';

function startTestServer() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'railreserve-test-'));
  const bookingsPath = path.join(tempDir, 'bookings.json');
  const server = createServer({ bookingsPath });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((done) => {
            server.close(() => {
              fs.rmSync(tempDir, { recursive: true, force: true });
              done();
            });
          }),
      });
    });
  });
}

test('GET /api/stations and /api/trains return valid data', async () => {
  const { baseUrl, close } = await startTestServer();
  try {
    const stationsRes = await fetch(`${baseUrl}/api/stations`);
    assert.equal(stationsRes.status, 200);
    const { stations } = await stationsRes.json();
    assert.ok(stations.length >= 5);

    const trainsRes = await fetch(`${baseUrl}/api/trains?from=MMCT&to=NDLS&date=2026-12-10`);
    assert.equal(trainsRes.status, 200);
    const { trains } = await trainsRes.json();
    assert.equal(trains.length, 1);
    assert.equal(trains[0].trainNumber, '12951');
    assert.equal(trains[0].classes['3A'].availableSeats, 64);
  } finally {
    await close();
  }
});

test('POST /api/bookings reserves seats, decrements availability, and cancellation restores seats', async () => {
  const { baseUrl, close } = await startTestServer();
  try {
    const bookingRes = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trainNumber: '12951',
        journeyDate: '2026-12-10',
        classCode: '3A',
        contactEmail: 'alice@example.com',
        passengers: [
          { name: 'Alice Sharma', age: 28, gender: 'Female' },
          { name: 'Bob Sharma', age: 30, gender: 'Male' },
        ],
      }),
    });
    assert.equal(bookingRes.status, 201);
    const { booking } = await bookingRes.json();
    assert.match(booking.pnr, /^\d{10}$/);
    assert.equal(booking.status, 'CONFIRMED');
    assert.equal(booking.totalFare, 4090);
    assert.equal(booking.passengers[0].coach, 'B1');
    assert.equal(booking.passengers[0].seatNumber, 1);

    // Check seat decrement
    const trainsAfterBook = await fetch(`${baseUrl}/api/trains?from=MMCT&to=NDLS&date=2026-12-10`);
    const { trains: t1 } = await trainsAfterBook.json();
    assert.equal(t1[0].classes['3A'].availableSeats, 62);

    // Lookup PNR
    const pnrRes = await fetch(`${baseUrl}/api/bookings/${booking.pnr}`);
    assert.equal(pnrRes.status, 200);
    const pnrData = await pnrRes.json();
    assert.equal(pnrData.booking.pnr, booking.pnr);

    // Cancel booking
    const cancelRes = await fetch(`${baseUrl}/api/bookings/${booking.pnr}/cancel`, {
      method: 'POST',
    });
    assert.equal(cancelRes.status, 200);
    const cancelData = await cancelRes.json();
    assert.equal(cancelData.booking.status, 'CANCELLED');

    // Verify seats restored
    const trainsAfterCancel = await fetch(`${baseUrl}/api/trains?from=MMCT&to=NDLS&date=2026-12-10`);
    const { trains: t2 } = await trainsAfterCancel.json();
    assert.equal(t2[0].classes['3A'].availableSeats, 64);
  } finally {
    await close();
  }
});

test('POST /api/bookings rejects invalid payloads and missing PNRs return 404', async () => {
  const { baseUrl, close } = await startTestServer();
  try {
    const badRes = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trainNumber: '12951',
        journeyDate: '2026-12-10',
        classCode: '3A',
        contactEmail: 'invalid-email',
        passengers: [],
      }),
    });
    assert.equal(badRes.status, 400);

    const missingPnr = await fetch(`${baseUrl}/api/bookings/1234567890`);
    assert.equal(missingPnr.status, 404);
  } finally {
    await close();
  }
});
