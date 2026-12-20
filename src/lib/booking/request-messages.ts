// H29: the sentence of a booking request for a slot that is no longer free (409 SLOT_UNAVAILABLE). Pure: the server
// (booking-request.ts) sends it and the request dialog (RequestButton) falls back to it, so client code may import it.
export const REQUEST_SLOT_GONE = 'Ca này không còn trống. Hãy chọn ca khác.'
