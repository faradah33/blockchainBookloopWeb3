function isCompletedSale(transaction) {
  const payment = String(transaction.paymentStatus || '').toLowerCase();
  const processing = String(transaction.processingStatus || transaction.status || '').toLowerCase();
  const shipping = String(transaction.shippingStatus || '').toLowerCase();
  return payment === 'paid'
    && (['completed', 'complete', 'done', 'selesai'].includes(processing)
      || ['delivered', 'completed', 'selesai'].includes(shipping));
}

function findBookForTransactionItem(books, item) {
  return books.find((book) => (
    book.id === item.bookId
    || (Array.isArray(book.copies)
      ? book.copies
      : book.digitalId ? [{ digitalId: book.digitalId }] : []).some((copy) => (
      copy.digitalId === item.digitalId || copy.digitalId === item.bookId
    ))
  ));
}

function getSellerTransactionItems(transaction, books) {
  return (transaction.items || []).filter((item) => findBookForTransactionItem(books, item));
}

export { isCompletedSale };

export function buildMonthlyCategorySales(monthlySales, transactions, books, categories) {
  return monthlySales.map((month) => {
    const categoryCounts = Object.fromEntries(categories.map((category) => [category, 0]));
    const monthTransactions = transactions.filter((transaction) => {
      const date = new Date(transaction.createdAt);
      return isCompletedSale(transaction)
        && !Number.isNaN(date.getTime())
        && date.getFullYear() === month.year
        && date.getMonth() === month.monthIndex;
    });

    monthTransactions.forEach((transaction) => {
      getSellerTransactionItems(transaction, books).forEach((item) => {
        const category = item.category || findBookForTransactionItem(books, item)?.category;
        if (categories.includes(category)) {
          categoryCounts[category] += Number(item.quantity) || 0;
        }
      });
    });
    return { categoryCounts, source: monthTransactions.length ? 'actual' : 'empty' };
  });
}
