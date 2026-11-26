from datetime import datetime, date
from sqlalchemy import BigInteger, DateTime, func
from sqlalchemy.orm import DeclarativeBase, mapped_column

Money = BigInteger  # كل المبالغ بالقروش


class Base(DeclarativeBase):
    pass


def ts_col():
    return mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
