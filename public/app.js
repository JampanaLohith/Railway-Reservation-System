const fromSelect = document.getElementById('from-select');
const toSelect = document.getElementById('to-select');
const dateInput = document.getElementById('date-input');
const searchForm = document.getElementById('search-form');
const swapButton = document.getElementById('swap-stations');
const trainsList = document.getElementById('trains-list');
const resultsCount = document.getElementById('results-count');

const pnrForm = document.getElementById('pnr-form');
const pnrInput = document.getElementById('pnr-input');
const pnrResult = document.getElementById('pnr-result');
const bookingsList = document.getElementById('bookings-list');
const refreshBookingsBtn = document.getElementById('refresh-bookings');

const bookingDialog = document.getElementById('booking-dialog');
const bookingForm = document.getElementById('booking-form');
const dialogSubtitle = document.getElementById('dialog-subtitle');
const dialogSummary = document.getElementById('dialog-summary');
const contactEmailInput = document.getElementById('contact-email');
const passengersContainer = document.getElementById('passengers-container');
const addPassengerBtn = document.getElementById('add-passenger');
const dialogTotalFare = document.getElementById('dialog-total-fare');
const closeDialogBtn = document.getElementById('close-dialog');
const cancelDialogBtn = document.getElementById('cancel-dialog');
const toastEl = document.getElementById('toast');

let activeBookingDraft = null;
let toastTimer = null;

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 3500);
}

function formatInr(amount) {
  return `₹${Number(amount).toLocaleString('en-IN')}`;
}

async function apiFetch(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

function setDefaultDate() {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const iso = `${yyyy}-${mm}-${dd}`;
  dateInput.min = iso;
  dateInput.value = iso;
}

async function loadStations() {
  const { stations } = await apiFetch('/api/stations');
  for (const station of stations) {
    const label = `${station.name} (${station.code})`;
    const optFrom = new Option(label, station.code);
    const optTo = new Option(label, station.code);
    fromSelect.add(optFrom);
    toSelect.add(optTo);
  }
}

async function searchTrains() {
  const params = new URLSearchParams({
    from: fromSelect.value,
    to: toSelect.value,
    date: dateInput.value,
  });
  const { trains } = await apiFetch(`/api/trains?${params}`);
  renderTrains(trains);
}

function renderTrains(trains) {
  trainsList.replaceChildren();
  resultsCount.textContent = `${trains.length} train${trains.length === 1 ? '' : 's'} found`;

  if (trains.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No trains match your selected route and date. Try clearing origin/destination filters.';
    trainsList.append(empty);
    return;
  }

  for (const train of trains) {
    const card = document.createElement('article');
    card.className = 'train-card';

    const top = document.createElement('div');
    top.className = 'train-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'train-title';
    const h3 = document.createElement('h3');
    h3.textContent = `${train.trainNumber} · ${train.name}`;
    const typeBadge = document.createElement('span');
    typeBadge.className = 'badge';
    typeBadge.textContent = train.type;
    titleWrap.append(h3, typeBadge);

    const route = document.createElement('div');
    route.className = 'train-route';

    const fromBlock = document.createElement('div');
    fromBlock.className = 'station-block';
    const fromTime = document.createElement('strong');
    fromTime.textContent = train.departureTime;
    const fromName = document.createElement('span');
    fromName.textContent = `${train.from.name} (${train.from.code})`;
    fromBlock.append(fromTime, fromName);

    const dur = document.createElement('div');
    dur.className = 'route-duration';
    dur.textContent = train.duration;

    const toBlock = document.createElement('div');
    toBlock.className = 'station-block';
    const toTime = document.createElement('strong');
    toTime.textContent = train.arrivalTime;
    const toName = document.createElement('span');
    toName.textContent = `${train.to.name} (${train.to.code})`;
    toBlock.append(toTime, toName);

    route.append(fromBlock, dur, toBlock);
    top.append(titleWrap, route);

    const classGrid = document.createElement('div');
    classGrid.className = 'class-grid';

    for (const [code, info] of Object.entries(train.classes)) {
      const tile = document.createElement('div');
      tile.className = 'class-tile';

      const head = document.createElement('div');
      head.className = 'class-tile-head';
      const codeSpan = document.createElement('span');
      codeSpan.textContent = code;
      const fareSpan = document.createElement('span');
      fareSpan.textContent = formatInr(info.fare);
      head.append(codeSpan, fareSpan);

      const avail = document.createElement('div');
      avail.className = `class-avail${info.availableSeats === 0 ? ' sold-out' : ''}`;
      avail.textContent =
        info.availableSeats > 0 ? `AVL ${info.availableSeats} seats` : 'WL / Sold Out';

      const bookBtn = document.createElement('button');
      bookBtn.type = 'button';
      bookBtn.className = 'btn btn-primary btn-sm';
      bookBtn.textContent = 'Book Now';
      bookBtn.disabled = info.availableSeats === 0;
      bookBtn.addEventListener('click', () => openBookingDialog(train, code, info));

      tile.append(head, avail, bookBtn);
      classGrid.append(tile);
    }

    card.append(top, classGrid);
    trainsList.append(card);
  }
}

function openBookingDialog(train, classCode, classInfo) {
  activeBookingDraft = {
    train,
    classCode,
    classInfo,
    journeyDate: dateInput.value,
  };

  dialogSubtitle.textContent = `${train.trainNumber} · ${train.name}`;
  dialogSummary.textContent = `${train.from.code} → ${train.to.code} on ${dateInput.value} | ${classInfo.label} | ${formatInr(classInfo.fare)} per passenger`;

  passengersContainer.replaceChildren();
  addPassengerRow();
  updateTotalFare();
  bookingDialog.showModal();
}

function addPassengerRow() {
  const currentCount = passengersContainer.children.length;
  if (currentCount >= 6) {
    showToast('Maximum 6 passengers allowed per booking.');
    return;
  }

  const row = document.createElement('div');
  row.className = 'passenger-row';

  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.placeholder = `Passenger ${currentCount + 1} Full Name`;
  nameInput.required = true;
  nameInput.minLength = 2;

  const ageInput = document.createElement('input');
  ageInput.type = 'number';
  ageInput.placeholder = 'Age';
  ageInput.min = 1;
  ageInput.max = 120;
  ageInput.required = true;

  const genderSelect = document.createElement('select');
  for (const g of ['Male', 'Female', 'Other']) {
    genderSelect.add(new Option(g, g));
  }

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'btn btn-ghost btn-sm';
  removeBtn.textContent = 'Remove';
  removeBtn.addEventListener('click', () => {
    if (passengersContainer.children.length > 1) {
      row.remove();
      updateTotalFare();
    }
  });

  row.append(nameInput, ageInput, genderSelect, removeBtn);
  passengersContainer.append(row);
  updateTotalFare();
}

function updateTotalFare() {
  if (!activeBookingDraft) return;
  const count = passengersContainer.children.length;
  dialogTotalFare.textContent = formatInr(count * activeBookingDraft.classInfo.fare);
}

function renderBookingCard(booking, { allowCancel = true } = {}) {
  const item = document.createElement('div');
  item.className = 'booking-item';

  const head = document.createElement('div');
  head.className = 'booking-item-head';

  const pnrStrong = document.createElement('strong');
  pnrStrong.textContent = `PNR: ${booking.pnr}`;

  const statusBadge = document.createElement('span');
  statusBadge.className = `badge ${booking.status === 'CONFIRMED' ? 'badge-ok' : 'badge-cancelled'}`;
  statusBadge.textContent = booking.status;

  head.append(pnrStrong, statusBadge);

  const routeMeta = document.createElement('div');
  routeMeta.className = 'booking-meta';
  routeMeta.textContent = `${booking.trainNumber} ${booking.trainName} · ${booking.from.code} → ${booking.to.code} (${booking.journeyDate}, ${booking.classCode})`;

  const paxMeta = document.createElement('div');
  paxMeta.className = 'booking-meta';
  const paxSummary = booking.passengers
    .map((p) => `${p.name} (${p.coach}-${p.seatNumber} ${p.berth}, ${p.status})`)
    .join(', ');
  paxMeta.textContent = `Passengers: ${paxSummary} · Total: ${formatInr(booking.totalFare)}`;

  item.append(head, routeMeta, paxMeta);

  if (allowCancel && booking.status === 'CONFIRMED') {
    const actions = document.createElement('div');
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-danger btn-sm';
    cancelBtn.textContent = 'Cancel Ticket';
    cancelBtn.addEventListener('click', () => cancelBooking(booking.pnr));
    actions.append(cancelBtn);
    item.append(actions);
  }

  return item;
}

async function loadBookings() {
  const { bookings } = await apiFetch('/api/bookings');
  bookingsList.replaceChildren();
  if (bookings.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No bookings yet. Search a train above to reserve seats.';
    bookingsList.append(empty);
    return;
  }
  for (const booking of bookings) {
    bookingsList.append(renderBookingCard(booking));
  }
}

async function cancelBooking(pnr) {
  try {
    await apiFetch(`/api/bookings/${pnr}/cancel`, { method: 'POST' });
    showToast(`PNR ${pnr} cancelled and seats released.`);
    await Promise.all([searchTrains(), loadBookings()]);
    if (pnrInput.value.trim() === pnr) {
      await lookupPnr(pnr);
    }
  } catch (err) {
    showToast(err.message);
  }
}

async function lookupPnr(pnr) {
  pnrResult.replaceChildren();
  try {
    const { booking } = await apiFetch(`/api/bookings/${pnr}`);
    pnrResult.append(renderBookingCard(booking));
  } catch (err) {
    const errDiv = document.createElement('div');
    errDiv.className = 'empty-state';
    errDiv.textContent = err.message;
    pnrResult.append(errDiv);
  }
}

searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  searchTrains().catch((err) => showToast(err.message));
});

swapButton.addEventListener('click', () => {
  const prevFrom = fromSelect.value;
  fromSelect.value = toSelect.value;
  toSelect.value = prevFrom;
});

addPassengerBtn.addEventListener('click', addPassengerRow);
closeDialogBtn.addEventListener('click', () => bookingDialog.close());
cancelDialogBtn.addEventListener('click', () => bookingDialog.close());

bookingForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeBookingDraft) return;

  const passengers = [...passengersContainer.children].map((row) => {
    const [nameEl, ageEl, genderEl] = row.querySelectorAll('input, select');
    return {
      name: nameEl.value.trim(),
      age: Number(ageEl.value),
      gender: genderEl.value,
    };
  });

  try {
    const { booking } = await apiFetch('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({
        trainNumber: activeBookingDraft.train.trainNumber,
        journeyDate: activeBookingDraft.journeyDate,
        classCode: activeBookingDraft.classCode,
        contactEmail: contactEmailInput.value.trim(),
        passengers,
      }),
    });
    bookingDialog.close();
    showToast(`Confirmed! Your PNR is ${booking.pnr}`);
    pnrInput.value = booking.pnr;
    await Promise.all([searchTrains(), loadBookings(), lookupPnr(booking.pnr)]);
  } catch (err) {
    showToast(err.message);
  }
});

pnrForm.addEventListener('submit', (e) => {
  e.preventDefault();
  lookupPnr(pnrInput.value.trim());
});

refreshBookingsBtn.addEventListener('click', () => {
  loadBookings().catch((err) => showToast(err.message));
});

async function init() {
  setDefaultDate();
  await loadStations();
  await Promise.all([searchTrains(), loadBookings()]);
}

init().catch((err) => showToast(err.message));
