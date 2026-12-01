import { useState } from 'react';
import { MessageSquareText, Phone } from 'lucide-react';
import { cleanPhone, loadPhone, savePhone, smsLink } from '../lib/contact.js';

export default function FamilyHelp({ message }) {
  const [phone, setPhone] = useState(loadPhone);
  const [draft, setDraft] = useState(phone);
  const [editing, setEditing] = useState(!phone);
  const [note, setNote] = useState('');

  const save = (event) => {
    event.preventDefault();
    const cleaned = cleanPhone(draft);
    if (!cleaned) {
      setNote('Số điện thoại chưa đúng (cần 8–15 chữ số).');
      return;
    }
    setPhone(cleaned);
    setDraft(cleaned);
    setEditing(false);
    setNote(savePhone(cleaned) ? 'Đã lưu trên máy này.' : 'Trình duyệt không cho lưu; số chỉ dùng cho lần này.');
  };

  const forget = () => {
    savePhone('');
    setPhone('');
    setDraft('');
    setEditing(true);
    setNote('Đã xóa số khỏi máy này.');
  };

  return (
    <div className="family-help">
      <h3>Khoan chuyển tiền. Hỏi người thân trước đã.</h3>
      {editing ? (
        <form onSubmit={save}>
          <label htmlFor="trusted-phone">Số người thân (chỉ lưu trên máy này)</label>
          <div className="phone-row">
            <input id="trusted-phone" type="tel" autoComplete="off" value={draft} onChange={(event) => setDraft(event.target.value)} />
            <button className="action" type="submit">Lưu</button>
          </div>
        </form>
      ) : (
        <>
          <div className="family-actions">
            <a className="family-button" href={`tel:${phone}`}><Phone size={17} /> Gọi người thân</a>
            <a className="family-button" href={smsLink(phone, message)}><MessageSquareText size={17} /> Nhắn người thân</a>
          </div>
          <p className="fine">
            {phone} · <button className="link-button" type="button" onClick={() => { setEditing(true); setNote(''); }}>Đổi số</button>
            {' · '}<button className="link-button" type="button" onClick={forget}>Xóa số</button>
          </p>
        </>
      )}
      {note && <p className="fine" role="status">{note}</p>}
    </div>
  );
}
