import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const BERTH_TYPES = ['LB', 'MB', 'UB', 'SL', 'SU'];
const CHAIR_BERTHS = ['WS', 'MS', 'AS'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Persistent JSON-backed store for trains, seat inventory, and PNR bookings.
 */
export class ReservationStore {
  /**
   * @param {object} options
   * @param {string} options.trainsPath Path to the seed trains JSON file.
   * @param {string} options.bookingsPath Path to the persisted bookings JSON file.
   */
  constructor({ trainsPath, bookingsPath }) {
    this.trainsPath = trainsPath;
    this.bookingsPath = bookingsPath;
    this.trains = JSON.parse(fs.readFileSync(trainsPath, 'utf8'));
    this.bookings = this.#loadBookings();
  }

  #loadBookings() {
    if (!fs.existsSync(this.bookingsPath)) {
      return [];
    }
    const raw = fs.readFileSync(this.bookingsPath, 'utf8').trim();
    return raw ? JSON.parse(raw) : [];
  }

  #saveBookings() {
    fs.mkdirSync(path.dirname(this.bookingsPath), { recursive: true });
    const tempPath = `${this.bookingsPath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(this.bookings, null, 2), 'utf8');
    fs.renameSync(tempPath, this.bookingsPath);
  }

  /**
   * Return sorted unique stations from all configured trains.
   */
  getStations() {
    const map = new Map();
    for (const train of this.trains) {
      map.set(train.from.code, train.from);
      map.set(train.to.code, train.to);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Count confirmed seats already booked for a given train, date, and class.
   */
  getBookedSeatCount(trainNumber, date, classCode) {
    let count = 0;
    for (const booking of this.bookings) {
      if (
        booking.status === 'CONFIRMED' &&
        booking.trainNumber === trainNumber &&
        booking.journeyDate === date &&
        booking.classCode === classCode
      ) {
        count += booking.passengers.length;
      }
    }
    return count;
  }

  /**
   * Search trains by optional origin, destination, and journey date.
   */
  searchTrains({ from = '', to = '', date = '' } = {}) {
    const fromQuery = from.trim().toUpperCase();
    const toQuery = to.trim().toUpperCase();
    const dayName = date ? this.#getDayName(date) : null;

    return this.trains
      .filter((train) => {
        if (fromQuery) {
          const matchesFrom =
            train.from.code.toUpperCase() === fromQuery ||
            train.from.name.toUpperCase().includes(fromQuery);
          if (!matchesFrom) return false;
        }
        if (toQuery) {
          const matchesTo =
            train.to.code.toUpperCase() === toQuery ||
            train.to.name.toUpperCase().includes(toQuery);
          if (!matchesTo) return false;
        }
        if (dayName && !train.days.includes(dayName)) {
          return false;
        }
        return true;
      })
      .map((train) => {
        const classes = {};
        for (const [code, info] of Object.entries(train.classes)) {
          const booked = date ? this.getBookedSeatCount(train.trainNumber, date, code) : 0;
          classes[code] = {
            ...info,
            availableSeats: Math.max(0, info.totalSeats - booked),
          };
        }
        return { ...train, classes };
      });
  }

  /**
   * Create a new reservation with atomic seat allocation and PNR generation.
   */
  createBooking({ trainNumber, journeyDate, classCode, contactEmail, passengers }) {
    if (!trainNumber || !journeyDate || !classCode) {
      throw new ValidationError('trainNumber, journeyDate, and classCode are required.');
    }
    if (!this.#isValidIsoDate(journeyDate)) {
      throw new ValidationError('journeyDate must be a valid YYYY-MM-DD date.');
    }
    if (!contactEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      throw new ValidationError('A valid contactEmail is required.');
    }
    if (!Array.isArray(passengers) || passengers.length === 0 || passengers.length > 6) {
      throw new ValidationError('Between 1 and 6 passengers are allowed per booking.');
    }

    const train = this.trains.find((t) => t.trainNumber === String(trainNumber));
    if (!train) {
      throw new NotFoundError(`Train ${trainNumber} not found.`);
    }

    const dayName = this.#getDayName(journeyDate);
    if (!train.days.includes(dayName)) {
      throw new ValidationError(
        `Train ${train.trainNumber} (${train.name}) does not operate on ${dayName}.`
      );
    }

    const classInfo = train.classes[classCode];
    if (!classInfo) {
      throw new ValidationError(`Class ${classCode} is not available on train ${train.trainNumber}.`);
    }

    const bookedCount = this.getBookedSeatCount(train.trainNumber, journeyDate, classCode);
    const available = classInfo.totalSeats - bookedCount;
    if (passengers.length > available) {
      throw new ConflictError(
        `Only ${available} seat(s) left in ${classCode} on ${journeyDate}.`
      );
    }

    const normalizedPassengers = passengers.map((p, idx) => {
      const name = String(p?.name ?? '').trim();
      const age = Number(p?.age);
      const gender = String(p?.gender ?? '').trim();
      if (name.length < 2) {
        throw new ValidationError(`Passenger ${idx + 1}: name must be at least 2 characters.`);
      }
      if (!Number.isInteger(age) || age < 1 || age > 120) {
        throw new ValidationError(`Passenger ${idx + 1}: age must be an integer between 1 and 120.`);
      }
      if (!['Male', 'Female', 'Other'].includes(gender)) {
        throw new ValidationError(`Passenger ${idx + 1}: gender must be Male, Female, or Other.`);
      }

      const seatIndex = bookedCount + idx + 1;
      const berthPool = classCode === 'EC' || classCode === 'CC' ? CHAIR_BERTHS : BERTH_TYPES;
      const berth = berthPool[(seatIndex - 1) % berthPool.length];
      return {
        name,
        age,
        gender,
        coach: `${classInfo.coachPrefix}1`,
        seatNumber: seatIndex,
        berth,
        status: 'CNF',
      };
    });

    const pnr = this.#generatePnr();
    const booking = {
      pnr,
      status: 'CONFIRMED',
      trainNumber: train.trainNumber,
      trainName: train.name,
      from: train.from,
      to: train.to,
      departureTime: train.departureTime,
      arrivalTime: train.arrivalTime,
      duration: train.duration,
      journeyDate,
      classCode,
      classLabel: classInfo.label,
      farePerPassenger: classInfo.fare,
      totalFare: classInfo.fare * normalizedPassengers.length,
      contactEmail: contactEmail.trim(),
      passengers: normalizedPassengers,
      createdAt: new Date().toISOString(),
    };

    this.bookings.unshift(booking);
    this.#saveBookings();
    return booking;
  }

  /**
   * List all bookings (newest first).
   */
  listBookings() {
    return this.bookings;
  }

  /**
   * Look up a single booking by its 10-digit PNR.
   */
  getBookingByPnr(pnr) {
    const normalized = String(pnr).trim();
    const booking = this.bookings.find((b) => b.pnr === normalized);
    if (!booking) {
      throw new NotFoundError(`No reservation found for PNR ${normalized}.`);
    }
    return booking;
  }

  /**
   * Cancel a confirmed booking and release its seats.
   */
  cancelBooking(pnr) {
    const booking = this.getBookingByPnr(pnr);
    if (booking.status === 'CANCELLED') {
      throw new ConflictError(`Booking ${booking.pnr} is already cancelled.`);
    }
    booking.status = 'CANCELLED';
    booking.cancelledAt = new Date().toISOString();
    for (const passenger of booking.passengers) {
      passenger.status = 'CAN';
    }
    this.#saveBookings();
    return booking;
  }

  #generatePnr() {
    let pnr;
    do {
      const randomNum = crypto.randomInt(1000000000, 9999999999);
      pnr = String(randomNum);
    } while (this.bookings.some((b) => b.pnr === pnr));
    return pnr;
  }

  #isValidIsoDate(dateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
    const parsed = new Date(`${dateStr}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(dateStr);
  }

  #getDayName(dateStr) {
    const parsed = new Date(`${dateStr}T00:00:00Z`);
    return DAY_NAMES[parsed.getUTCDay()];
  }
}

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 400;
  }
}

export class NotFoundError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 404;
  }
}

export class ConflictError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 409;
  }
}
